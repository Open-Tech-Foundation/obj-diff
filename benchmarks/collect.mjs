// Runs the diff/patch benchmarks and writes table-ready JSON that the docs
// render directly. Run from the repo root: tsr benchmarks:collect
//
// Outputs:
//   website/app/docs/benchmarks/results.json   (op counts, diff speed, patch speed)
//   website/app/docs/comparison/accuracy.json  (native-type correctness matrix)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { measure } from 'mitata';
import { diff as objDiff, patch as objPatch } from '../packages/obj-diff/dist/index.js';
import mdiff from 'microdiff';
import { diff as deepDiffTs, applyDiff as deepDiffTsApply } from 'deep-diff-ts';
import { detailedDiff as deepObjectDiff } from 'deep-object-diff';
import { diff as justDiff } from 'just-diff';
import { diffApply as justApply } from 'just-diff-apply';
import { detailedDiff as adobeDiff } from '@adobe/optimized-diff';
import { getDiff as recursiveDiff } from 'recursive-diff';
import * as jsondiffpatch from 'jsondiffpatch';
import * as fastJsonPatchRaw from 'fast-json-patch';
// v3 exposes helpers on the default export in ESM; use whichever surface exists.
const fastJsonPatch = fastJsonPatchRaw.default ?? fastJsonPatchRaw;

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, '..', 'website', 'app', 'docs', 'benchmarks', 'results.json');
const ACCURACY_OUT = join(here, '..', 'website', 'app', 'docs', 'comparison', 'accuracy.json');

const clone = (o) => structuredClone(o);
const generatedAt = new Date().toISOString().slice(0, 10);

// Pick ONE unit for a whole column (from its median) so every cell in the
// column is directly comparable — otherwise a column mixes ns/µs/ms and "943 ns"
// looks larger than "4.33 ms". Format to ~3 significant figures in that unit.
function pickUnit(nsValues) {
  const vals = nsValues.filter((v) => v != null).sort((a, b) => a - b);
  const median = vals.length ? vals[Math.floor(vals.length / 2)] : 0;
  if (median >= 1e6) return { div: 1e6, label: "ms" };
  if (median >= 1e3) return { div: 1e3, label: "µs" };
  return { div: 1, label: "ns" };
}

function fmtIn(ns, unit) {
  if (ns == null) return "—";
  const v = ns / unit.div;
  let s;
  if (v >= 100) s = v.toFixed(0);
  else if (v >= 10) s = v.toFixed(1);
  else if (v >= 1) s = v.toFixed(2);
  else if (v >= 0.1) s = v.toFixed(3);
  else s = Number(v.toPrecision(2)).toString(); // keep 2 sig figs for tiny values
  return `${s} ${unit.label}`;
}

// Measure avg latency (ns); returns null if the library throws on this input.
async function time(fn) {
  try { fn(); } catch { return null; }
  const s = await measure(fn, { min_cpu_time: 120 * 1e6 });
  return s.avg;
}

// A "diff" that serializes to roughly the size of the data itself is not a diff
// — it's a whole-value replacement (e.g. recursive-diff dumps the entire array
// because it doesn't understand TypedArrays). Discard those cells so a library
// that skips the work can't post a misleadingly fast time or win the column.
function isRealDiff(out, sc) {
  const dataSize = JSON.stringify(sc.b)?.length ?? 0;
  if (dataSize <= 2000) return true; // small scenarios: any output is legitimate
  const diffSize = JSON.stringify(out)?.length ?? 0;
  return diffSize < dataSize * 0.5;
}

// Build a transposed table: libraries as rows, scenarios as columns, with the
// fastest cell per column flagged. Keeps the docs rendering trivial. When
// `validate` is set, a cell is discarded (—) unless the library's output passes.
async function buildTable(libNames, runners, scenarios, validate) {
  const raw = {}; // lib -> [ns|null per scenario]
  for (const lib of libNames) {
    raw[lib] = [];
    for (const sc of scenarios) {
      let ns = null;
      try {
        const out = runners[lib](sc.a, sc.b);
        if (!validate || validate(out, sc)) ns = await time(() => runners[lib](sc.a, sc.b));
      } catch { /* leave null */ }
      raw[lib].push(ns);
    }
    process.stderr.write(`  timed ${lib}\n`);
  }
  const best = scenarios.map((_, i) => {
    const vals = libNames.map((l) => raw[l][i]).filter((v) => v != null);
    return vals.length ? Math.min(...vals) : null;
  });
  const units = scenarios.map((_, i) => pickUnit(libNames.map((l) => raw[l][i])));
  const rows = libNames.map((lib) => ({
    lib,
    // `text` is the display string in the column's shared unit; `ns` is the raw
    // measured average (null when discarded) so charts can compute bar widths
    // from reproducible numbers instead of parsing formatted text.
    cells: raw[lib].map((ns, i) => ({ text: fmtIn(ns, units[i]), ns, best: ns != null && ns === best[i] })),
  }));
  return { scenarios: scenarios.map((s) => s.short), rows };
}

const N = 10000;
const arr = () => Array.from({ length: N }, (_, i) => i);
const ta1 = new Uint32Array(N);
const ta2 = new Uint32Array(N);
ta2[5000] = 9999;

// ---------- Diff speed ----------
const diffRunners = {
  '@opentf/obj-diff': (a, b) => objDiff(a, b),
  microdiff: (a, b) => mdiff(a, b),
  'deep-diff-ts': (a, b) => deepDiffTs(a, b),
  'deep-object-diff': (a, b) => deepObjectDiff(a, b),
  'just-diff': (a, b) => justDiff(a, b),
  '@adobe/optimized-diff': (a, b) => adobeDiff(a, b),
  'recursive-diff': (a, b) => recursiveDiff(a, b),
  jsondiffpatch: (a, b) => jsondiffpatch.diff(a, b),
};
const diffLibs = Object.keys(diffRunners);

const diffScenarios = [
  { short: '1 prop', a: { a: 1, b: { c: 2 }, d: [1, 2, 3] }, b: { a: 1, b: { c: 99 }, d: [1, 2, 3] } },
  { short: 'Mixed', a: { str: 'hi', num: 42, arr: [1, 2], obj: { a: 1 } }, b: { str: 'yo', num: 42, arr: [1, 3], obj: { a: 2, b: 3 } } },
  { short: 'Deep (9×)', a: { a: { b: { c: { d: { e: { f: { g: { h: { i: 1 } } } } } } } } }, b: { a: { b: { c: { d: { e: { f: { g: { h: { i: 2 } } } } } } } } } },
  { short: 'Array 10k', a: { arr: arr() }, b: { arr: arr().map((v, i) => (i === 5000 ? 9999 : v)) } },
  { short: 'TypedArray 10k', a: { arr: ta1 }, b: { arr: ta2 } },
];

process.stderr.write('diff speed:\n');
const diffTable = await buildTable(diffLibs, diffRunners, diffScenarios, isRealDiff);

// ---------- Patch speed (diff + apply round-trip) ----------
const patchRunners = {
  '@opentf/obj-diff': (a, b) => objPatch(a, objDiff(a, b)),
  jsondiffpatch: (a, b) => jsondiffpatch.patch(clone(a), jsondiffpatch.diff(a, b)),
  // just-diff is diff-only; patching needs its companion package just-diff-apply.
  'just-diff + just-diff-apply': (a, b) => justApply(clone(a), justDiff(a, b)),
  'deep-diff-ts': (a, b) => deepDiffTsApply(clone(a), deepDiffTs(a, b)),
  'fast-json-patch': (a, b) => fastJsonPatch.applyPatch(clone(a), fastJsonPatch.compare(a, b)).newDocument,
};
const patchLibs = Object.keys(patchRunners);

const patchScenarios = [
  { short: '1 prop', a: { a: 1, b: { c: 2 }, d: [1, 2, 3] }, b: { a: 1, b: { c: 99 }, d: [1, 2, 3] } },
  { short: 'Mixed', a: { str: 'hi', num: 42, arr: [1, 2], obj: { a: 1 } }, b: { str: 'yo', num: 42, arr: [1, 3], obj: { a: 2, b: 3 } } },
  { short: 'Array 10k', a: { arr: arr() }, b: { arr: arr().map((v, i) => (i === 5000 ? 9999 : v)) } },
];

process.stderr.write('patch round-trip:\n');
const patchTable = await buildTable(patchLibs, patchRunners, patchScenarios);

// ---------- Diff size (deterministic op counts) ----------
// One count per library per edit, in each library's own op format:
// op-array libraries count entries; deep-object-diff (detailedDiff tree)
// counts leaf entries across added/deleted/updated; jsondiffpatch counts
// leaf deltas (it also detects the shift; see its Array 10k latency in
// the speed table for the cost). A library that throws records null,
// rendered as "—".
// @adobe/optimized-diff is excluded: its array diff is value-based rather
// than index-based (it reports {} for a middle removal), so a leaf count
// would not be comparable patch operations.
const base = arr();
const opScenarios = [
  { label: 'Insert 1 element at the front', b: [-1, ...base] },
  { label: 'Insert 1 element in the middle', b: [...base.slice(0, N / 2), -1, ...base.slice(N/2)] },
  { label: 'Remove 1 element from the middle', b: base.filter((_, i) => i !== N / 2) },
  { label: 'Remove a run of 10 elements', b: [...base.slice(0, N / 2), ...base.slice(N/2 + 10)] },
];
function leafCount(x) {
  if (Array.isArray(x)) return x.reduce((s, v) => s + leafCount(v), 0);
  if (x && typeof x === 'object') return Object.values(x).reduce((s, v) => s + leafCount(v), 0);
  return 1;
}
const opCountRunners = {
  '@opentf/obj-diff': (a, b) => objDiff(a, b).length,
  microdiff: (a, b) => mdiff(a, b).length,
  'just-diff': (a, b) => justDiff(a, b).length,
  'deep-diff-ts': (a, b) => deepDiffTs(a, b).length,
  'recursive-diff': (a, b) => recursiveDiff(a, b).length,
  'deep-object-diff': (a, b) => {
    const d = deepObjectDiff(a, b);
    return leafCount(d.added) + leafCount(d.deleted) + leafCount(d.updated);
  },
  'fast-json-patch': (a, b) => fastJsonPatch.compare(a, b).length,
  jsondiffpatch: (a, b) => {
    const delta = jsondiffpatch.diff(a, b);
    if (!delta) return 0;
    const walk = (d) => {
      if (Array.isArray(d)) return 1;
      let s = 0;
      for (const [k, v] of Object.entries(d)) if (k !== '_t') s += walk(v);
      return s;
    };
    return walk(delta);
  },
};
const opCounts = opScenarios.map((sc) => ({
  label: sc.label,
  counts: Object.fromEntries(
    Object.entries(opCountRunners).map(([lib, run]) => {
      try {
        return [lib, run(base, sc.b)];
      } catch {
        return [lib, null];
      }
    }),
  ),
}));

// TypedArray speedup factor for the prose callout.
const objTaNs = await time(() => objDiff({ arr: ta1 }, { arr: ta2 }));
const microTaNs = await time(() => mdiff({ arr: ta1 }, { arr: ta2 }));
const taFactor = objTaNs && microTaNs ? Math.round(microTaNs / objTaNs) : null;

const data = {
  meta: { generatedAt, arraySize: N, taFactor, regenerate: 'tsr benchmarks:collect' },
  opCounts,
  diffTable,
  patchTable,
};
writeFileSync(OUT, JSON.stringify(data, null, 2) + '\n');
process.stderr.write(`wrote ${OUT}\n`);

// ---------- Accuracy (native-type correctness) ----------
const accuracyCases = [
  { name: 'Nested Objects', get: () => [{ a: { b: 1 } }, { a: { b: 2 } }] },
  { name: 'Dates', get: () => [{ d: new Date('2024-01-01') }, { d: new Date('2024-01-02') }] },
  { name: 'RegExps', get: () => [{ regex: /foo/g }, { regex: /bar/g }] },
  { name: 'Maps', get: () => [new Map([['key', 1]]), new Map([['key', 2], ['new', 3]])] },
  { name: 'Sets', get: () => [new Set([1, 2]), new Set([2, 3])] },
  { name: 'TypedArrays', get: () => [new Uint8Array([1, 2, 3]), new Uint8Array([1, 4, 3])] },
  { name: 'Circular References', get: () => { const a = { id: 1 }; a.self = a; return [a, { id: 1, self: { id: 2 } }]; } },
  { name: 'BigInt', get: () => [{ n: 1n }, { n: 2n }] },
  // collect.mjs runs under Bun (see tasks.toml), which has native Temporal.
  { name: 'Temporal', get: () => [{ d: Temporal.PlainDate.from('2026-01-01') }, { d: Temporal.PlainDate.from('2026-01-02') }] },
];

function hasChanges(result) {
  if (!result) return false;
  if (Array.isArray(result)) return result.length > 0;
  if (typeof result === 'object') {
    if (result.added || result.updated || result.deleted) {
      return (
        Object.keys(result.added || {}).length > 0 ||
        Object.keys(result.updated || {}).length > 0 ||
        Object.keys(result.deleted || {}).length > 0
      );
    }
    return Object.keys(result).length > 0;
  }
  return false;
}

const accuracy = diffLibs.map((name) => {
  const results = {};
  for (const tc of accuracyCases) {
    try {
      const [a, b] = tc.get();
      results[tc.name] = hasChanges(diffRunners[name](a, b)) ? 'pass' : 'fail';
    } catch {
      results[tc.name] = 'crash';
    }
  }
  return { name, results };
});

const accuracyData = {
  meta: { generatedAt, categories: accuracyCases.map((c) => c.name), regenerate: 'tsr benchmarks:collect' },
  libraries: accuracy,
};
writeFileSync(ACCURACY_OUT, JSON.stringify(accuracyData, null, 2) + '\n');
process.stderr.write(`wrote ${ACCURACY_OUT}\n`);
