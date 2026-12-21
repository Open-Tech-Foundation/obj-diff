// Dependency-free horizontal bar chart for the deterministic diff-size
// table (opCounts in website/app/docs/benchmarks/results.json), adapted
// from the ES-Runtime site's BenchChart pattern. Counts span orders of
// magnitude (1 vs 10,001 ops), so bar widths use a log10 scale while the
// exact counts render as text. Fully server-rendered; no chart library.
//
// NOTE: the @opentf/afw compiler rewrites every `.map()` into a reactive
// list helper, so non-render computations must use plain loops (never
// `.map`), and dynamic styles must be objects (a style string becomes
// Object.assign(...,str)).

function maxOf(rows) {
  let max = 1;
  for (const r of rows) {
    if (r.obj > max) max = r.obj;
    if (r.micro > max) max = r.micro;
  }
  return max;
}

// Log-scale width so a 1-op diff stays visible next to a 10,001-op one.
function pctOf(v, max) {
  if (v <= 1) return 2;
  return Math.max(2, (Math.log10(v) / Math.log10(max)) * 100);
}

function BarRow({ label, value, max, hero }) {
  const bar = hero ? "bg-violet-600 dark:bg-violet-400" : "bg-rose-500 dark:bg-rose-400";
  const text = hero
    ? "text-violet-700 dark:text-violet-300 font-bold"
    : "text-zinc-500 dark:text-zinc-400 font-medium";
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
        {label}
      </div>
      <div role="cell" class="col-span-9 flex items-center gap-1.5 pr-1">
        <div class="h-3 flex-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
          <div class={"h-full rounded-full " + bar} style={{ width: pctOf(value, max) + "%" }} />
        </div>
        <span
          class={"w-20 shrink-0 whitespace-nowrap text-right text-[11px] tabular-nums " + text}
        >
          {value.toLocaleString()}
        </span>
      </div>
    </div>
  );
}

export default function OpCountBars({ rows }) {
  const max = maxOf(rows);
  return (
    <div class="space-y-6">
      {rows.map((r) => {
        const entries = [
          { label: "obj-diff", value: r.obj, hero: true },
          { label: "microdiff", value: r.micro, hero: false },
        ];
        entries.sort((a, b) => a.value - b.value);
        return (
          <div>
            <div class="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              {r.label}
            </div>
            <div role="table" aria-label={r.label}>
              <div role="rowgroup" class="space-y-2">
                {entries.map((e) => (
                  <BarRow label={e.label} value={e.value} max={max} hero={e.hero} />
                ))}
              </div>
            </div>
          </div>
        );
      })}
      <p class="text-[11px] text-zinc-400 dark:text-zinc-500">
        Bars use a logarithmic scale — the counts are labelled exactly.
      </p>
    </div>
  );
}
