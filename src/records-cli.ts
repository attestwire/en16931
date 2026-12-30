import { readFileSync, statSync } from "node:fs";
import { compareFinancialRecords } from "./financial-comparison.js";
import { validate } from "./validate.js";

function localFile(path: string) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw new Error();
  return readFileSync(path);
}

export function checkRecords(paths: string[]) {
  if (paths.length !== 2) {
    console.error("Provide two local files. Run en16931 --check-records invoice.xml records.json");
    return 2;
  }
  try {
    const xml = localFile(paths[0]!);
    const records = JSON.parse(localFile(paths[1]!).toString("utf8"));
    const result = validate(xml);
    const comparison = compareFinancialRecords(xml, records);
    console.log(JSON.stringify({
      valid: result.valid,
      errors: result.errors.map(f => f.rule),
      warnings: result.warnings.map(f => f.rule),
      comparison,
      guidance: "A match covers the supplied records only. Confirm any bank change with the supplier through a trusted contact before paying.",
    }));
    return result.valid && !result.warnings.length && comparison.status === "matched" ? 0 : 1;
  } catch {
    console.error("Check that both files are readable, at most 16 MiB each, and the records file contains valid JSON.");
    return 2;
  }
}
