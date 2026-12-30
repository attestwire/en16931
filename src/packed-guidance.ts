// Only a chosen language is inflated. No runtime fetches, file reads or
// platform-specific imports, so this also works in the browser and Workers.
import { inflateRaw } from "./facturx-pdf.js";

type Pair = readonly [string, string];
type Packed = Record<string, readonly [string, number]>;

export function packedGuidance(rules: readonly string[], languages: Packed) {
  const ids = new Map(rules.map((rule, index) => [rule, index]));
  const cache = new Map<string, Pair[]>();
  return (code: string, rule: string): Pair | undefined => {
    const id = ids.get(rule);
    if (id === undefined || !Object.hasOwn(languages, code)) return;
    let rows = cache.get(code);
    if (!rows) {
      const [encoded, size] = languages[code]!;
      const binary = atob(encoded);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
      const json = new TextDecoder().decode(inflateRaw(bytes, size));
      rows = JSON.parse(json) as Pair[];
      cache.set(code, rows);
    }
    return rows[id];
  };
}
