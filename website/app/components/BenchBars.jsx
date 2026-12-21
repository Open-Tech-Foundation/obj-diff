// Dependency-free horizontal bar charts for the generated benchmark tables
// (benchmarks/collect.mjs -> website/app/docs/benchmarks/results.json),
// adapted from the ES-Runtime site's BenchChart pattern: each library's
// average latency renders as a bar width relative to the slowest library
// in that scenario, libraries are ordered fastest-first (discarded cells
// last), each library has its own brand color, and the exact formatted
// value renders as text (winner bold). Fully server-rendered at build
// time; no chart library and no client JS.
//
// Data shape: `groups` is one entry per scenario, each with `cells` — one
// per library in table order: { lib, text, ns, best } (`ns` is the raw
// measured average from collect.mjs; null renders as "—").
//
// NOTE: the @opentf/afw compiler rewrites every `.map()` into a reactive
// list helper, so non-render computations must use plain loops (never
// `.map`), and dynamic styles must be objects (a style string becomes
// Object.assign(...,str)).

const PKG = "@opentf/obj-diff";

// One bar/text color pair per library (obj-diff keeps the site violet).
// Exported for OpCountBars so both charts color libraries identically.
export const BRANDS = {
  "@opentf/obj-diff": {
    bar: "bg-violet-600 dark:bg-violet-400",
    text: "text-violet-700 dark:text-violet-300 font-bold",
  },
  microdiff: {
    bar: "bg-rose-500 dark:bg-rose-400",
    text: "text-rose-700 dark:text-rose-300 font-bold",
  },
  "deep-diff-ts": {
    bar: "bg-sky-500 dark:bg-sky-400",
    text: "text-sky-700 dark:text-sky-300 font-bold",
  },
  "deep-object-diff": {
    bar: "bg-teal-500 dark:bg-teal-400",
    text: "text-teal-700 dark:text-teal-300 font-bold",
  },
  "just-diff": {
    bar: "bg-amber-500 dark:bg-amber-400",
    text: "text-amber-700 dark:text-amber-300 font-bold",
  },
  "just-diff + just-diff-apply": {
    bar: "bg-amber-500 dark:bg-amber-400",
    text: "text-amber-700 dark:text-amber-300 font-bold",
  },
  "@adobe/optimized-diff": {
    bar: "bg-fuchsia-500 dark:bg-fuchsia-400",
    text: "text-fuchsia-700 dark:text-fuchsia-300 font-bold",
  },
  "recursive-diff": {
    bar: "bg-emerald-500 dark:bg-emerald-400",
    text: "text-emerald-700 dark:text-emerald-300 font-bold",
  },
  jsondiffpatch: {
    bar: "bg-orange-500 dark:bg-orange-400",
    text: "text-orange-700 dark:text-orange-300 font-bold",
  },
  "fast-json-patch": {
    bar: "bg-cyan-500 dark:bg-cyan-400",
    text: "text-cyan-700 dark:text-cyan-300 font-bold",
  },
};
export const FALLBACK = {
  bar: "bg-zinc-400 dark:bg-zinc-500",
  text: "text-zinc-900 dark:text-zinc-100 font-bold",
};
const DIM = "text-zinc-500 dark:text-zinc-400 font-medium";

// Fastest first; discarded (null) cells last, ties keep collect order.
function sortedCells(cells) {
  const out = [...cells];
  out.sort((a, b) => {
    const av = typeof a.ns === "number" ? a.ns : Infinity;
    const bv = typeof b.ns === "number" ? b.ns : Infinity;
    return av - bv;
  });
  return out;
}

function maxOf(cells) {
  let max = 0;
  for (const c of cells) {
    if (typeof c.ns === "number" && c.ns > max) max = c.ns;
  }
  return max || 1;
}

export default function BenchBars({ groups }) {
  return (
    <div class="space-y-8">
      {groups.map((g) => {
        const max = maxOf(g.cells);
        const cells = sortedCells(g.cells);
        return (
          <div>
            <div class="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              {g.scenario}
            </div>
            <div role="table" aria-label={g.scenario}>
              <div
                role="rowgroup"
                class="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500"
              >
                <div role="row" class="grid grid-cols-12 gap-2">
                  <div role="columnheader" class="col-span-3">
                    Library
                  </div>
                  <div role="columnheader" class="col-span-9">
                    Average latency (lower is better)
                  </div>
                </div>
              </div>
              <div role="rowgroup" class="space-y-2">
                {cells.map((c) => {
                  const hero = c.lib === PKG;
                  const brand = BRANDS[c.lib] || FALLBACK;
                  const pct = typeof c.ns === "number" ? Math.max((c.ns / max) * 100, 2) : 0;
                  return (
                    <div role="row" class="grid grid-cols-12 items-center gap-2">
                      <div
                        role="cell"
                        class={
                          "col-span-3 truncate text-[11px] " +
                          (hero
                            ? "font-semibold text-zinc-900 dark:text-zinc-100"
                            : "font-medium text-zinc-700 dark:text-zinc-300")
                        }
                      >
                        {hero ? "obj-diff" : c.lib}
                      </div>
                      <div role="cell" class="col-span-9 flex items-center gap-1.5 pr-1">
                        <div class="h-3 flex-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                          <div
                            class={"h-full rounded-full " + brand.bar}
                            style={{ width: pct + "%" }}
                          />
                        </div>
                        <span
                          class={
                            "w-20 shrink-0 whitespace-nowrap text-right text-[11px] tabular-nums " +
                            (c.best ? brand.text : DIM)
                          }
                        >
                          {c.text}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
