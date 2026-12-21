import { decode, encode, parse, type Refs, SerializeError, stringify } from "@opentf/serialize";
import type { DiffType } from "./constants";
import type { DiffResult } from "./types";

/**
 * Self-describing wire codec for diffs. `diff()` returns live objects by
 * reference, so `JSON.stringify` mangles them (Date→string, Map/Set→`{}`,
 * TypedArray→numeric object, BigInt→throws).
 *
 * The codec itself lives in [`@opentf/serialize`](https://github.com/Open-Tech-Foundation/js-serialize);
 * obj-diff only shapes the low-level `encode`/`decode` envelope into its
 * per-op diff format. `serialize` keeps `value`/`path` readable JSON but
 * replaces every special value with a lightweight reference token `"@n"` and
 * collects the real types in a per-op `$refs` table (`{ "n": { _t, _v } }`).
 * `deserialize` resolves the tokens back into live typed values so `patch`
 * reconstructs them across a process boundary.
 *
 * All supported native types (`Date`, `Map`, `Set`, `TypedArray`, `ArrayBuffer`,
 * `DataView`, `Error`, `URL`, `BigInt`, `Temporal`, `NaN`/`±Infinity`/`-0`,
 * `undefined`, …), circular references and shared identity are handled by the
 * shared codec. Unsupported values (symbols, functions, class instances) throw
 * a `SerializeError`. Deserializing a `Temporal` value needs a `Temporal`
 * implementation (native global or a polyfill installed on `globalThis`).
 */

type WireOp = { type: DiffType; path: unknown[]; value?: unknown; $refs?: Refs };

/** Encode a diff into a self-describing JSON string that survives transport. */
export function serialize(patches: DiffResult[]): string {
  const wire: WireOp[] = patches.map((op) => {
    const hasValue = "value" in op;
    const { values, refs } = hasValue ? encode([op.path, op.value]) : encode([op.path]);
    const out: WireOp = { type: op.type, path: values[0] as unknown[] };
    if (hasValue) out.value = values[1];
    if (refs) out.$refs = refs;
    return out;
  });
  return JSON.stringify(wire);
}

/** Decode a string produced by `serialize` back into a diff with live typed values. */
export function deserialize(wire: string): DiffResult[] {
  let raw: unknown;
  try {
    raw = JSON.parse(wire);
  } catch (e) {
    throw new SerializeError(
      "INVALID_JSON",
      `deserialize: invalid JSON (${e instanceof Error ? e.message : String(e)})`,
    );
  }
  if (!Array.isArray(raw)) {
    throw new SerializeError("INVALID_ENVELOPE", "deserialize: wire must be a JSON array of ops");
  }
  return raw.map((op, i) => {
    if (typeof op !== "object" || op === null || Array.isArray(op)) {
      throw new SerializeError("INVALID_ENVELOPE", `deserialize: op ${i} must be an object`);
    }
    const { type, path, value, $refs } = op as {
      type?: unknown;
      path?: unknown;
      value?: unknown;
      $refs?: Refs;
    };
    if (!Number.isInteger(type) || (type as number) < 0 || (type as number) > 4) {
      throw new SerializeError(
        "INVALID_ENVELOPE",
        `deserialize: op ${i} has an invalid type (expected an integer 0-4)`,
      );
    }
    if (!Array.isArray(path)) {
      throw new SerializeError("INVALID_ENVELOPE", `deserialize: op ${i} path must be an array`);
    }
    const hasValue = "value" in op;
    const values = hasValue ? decode([path, value], $refs) : decode([path], $refs);
    const out: DiffResult = { type: type as DiffType, path: values[0] as unknown[] };
    if (hasValue) out.value = values[1];
    return out;
  });
}

export { parse, SerializeError, stringify };
