import { validate, type ValidateOptions } from "./validate.js";

/** Use a synthetic scenario ID. The ID and rule codes appear in CI output. */
export interface InvoiceRegressionCase {
  id: string;
  document: string | Uint8Array | ArrayBuffer;
  /** Defaults to a readable, valid invoice. Rules here must be present. */
  expect?: {
    valid?: boolean;
    readable?: boolean;
    errors?: readonly string[];
    warnings?: readonly string[];
    noWarnings?: boolean;
  };
}

/** JSON-safe baseline. No document bytes, amounts, paths or messages. */
export interface InvoiceRegressionSnapshot {
  version: 1;
  cases: {
    id: string;
    readable: boolean;
    valid: boolean;
    errors: string[];
    warnings: string[];
  }[];
}

export interface InvoiceRegressionOptions {
  validation?: ValidateOptions;
  baseline?: InvoiceRegressionSnapshot;
}

export interface InvoiceRegressionResult {
  passed: boolean;
  /** IDs that failed expectations, gained findings, lost validity or were removed. */
  regressions: string[];
  removed: string[];
  cases: Array<InvoiceRegressionSnapshot["cases"][number] & {
    passed: boolean;
    addedErrors: string[];
    addedWarnings: string[];
    missingErrors: string[];
    missingWarnings: string[];
    unexpectedValidity: boolean;
    unexpectedReadability: boolean;
    unexpectedWarnings: boolean;
  }>;
  snapshot: InvoiceRegressionSnapshot;
}

function checkId(id: unknown, used: Set<string>): asserts id is string {
  if (typeof id !== "string" || !id.trim() || id.length > 128 || /[\x00-\x1f\x7f]/.test(id) || used.has(id))
    throw new TypeError("Give each invoice test a unique, nonempty ID of up to 128 characters.");
  used.add(id);
}

function checkRules(rules: unknown): asserts rules is string[] {
  if (!Array.isArray(rules) || Array.from(rules).some((r) => typeof r !== "string" || !r.trim()))
    throw new TypeError("Use an array of rule IDs for errors and warnings.");
}

// A second occurrence of a rule on another line should be detected too.
function difference(now: readonly string[], before: readonly string[]): string[] {
  const left = new Map<string, number>();
  for (const rule of before) left.set(rule, (left.get(rule) ?? 0) + 1);
  return now.filter((rule) => {
    const count = left.get(rule) ?? 0;
    if (!count) return true;
    left.set(rule, count - 1);
    return false;
  });
}

/**
 * Check generated invoice files in memory before shipping an integration.
 * Pass the previous successful snapshot to flag new findings or missing cases.
 * A new case has no baseline. Its expectations still apply. Keep the same
 * validation options across runs. A negative test still requires a readable
 * invoice unless expect.readable is explicitly false.
 */
export function runInvoiceRegression(
  scenarios: readonly InvoiceRegressionCase[],
  options: InvoiceRegressionOptions = {},
): InvoiceRegressionResult {
  if (!Array.isArray(scenarios) || !scenarios.length)
    throw new TypeError("Add at least one invoice test before running the suite.");
  const baseline = options.baseline;
  const prior = new Map<string, InvoiceRegressionSnapshot["cases"][number]>();
  const used = new Set<string>();
  if (baseline !== undefined) {
    if (baseline?.version !== 1 || !Array.isArray(baseline.cases) || !baseline.cases.length)
      throw new TypeError("Use the snapshot from a previous invoice test run.");
    for (const c of baseline.cases) {
      checkId(c?.id, used);
      checkRules(c.errors);
      checkRules(c.warnings);
      if (typeof c.readable !== "boolean" || typeof c.valid !== "boolean" ||
          c.valid !== (c.readable && c.errors.length === 0))
        throw new TypeError("The saved test result is inconsistent. Use an unedited snapshot.");
      prior.set(c.id, c);
    }
    used.clear();
  }
  const snapshot: InvoiceRegressionSnapshot = { version: 1, cases: [] };
  const cases: InvoiceRegressionResult["cases"] = [];
  for (const scenario of scenarios) {
    checkId(scenario?.id, used);
    const { id, document, expect = {} } = scenario;
    if (!expect || typeof expect !== "object" || Array.isArray(expect) ||
        Object.keys(expect).some((k) => !["valid", "readable", "errors", "warnings", "noWarnings"].includes(k)) ||
        [expect.valid, expect.readable, expect.noWarnings].some((v) => v !== undefined && typeof v !== "boolean"))
      throw new TypeError("Use valid, readable, errors, warnings or noWarnings for invoice test expectations.");
    if (expect.errors !== undefined) checkRules(expect.errors);
    if (expect.warnings !== undefined) checkRules(expect.warnings);
    const result = validate(document, options.validation);
    const readable = result.invoice !== null;
    const errors = result.errors.map((e) => e.rule).sort();
    const warnings = result.warnings.map((e) => e.rule).sort();
    const entry = { id, readable, valid: result.valid, errors, warnings };
    snapshot.cases.push(entry);
    const old = prior.get(id);
    const addedErrors = old ? difference(errors, old.errors) : [];
    const addedWarnings = old ? difference(warnings, old.warnings) : [];
    const missingErrors = difference(expect.errors ?? [], errors);
    const missingWarnings = difference(expect.warnings ?? [], warnings);
    const unexpectedValidity = result.valid !== (expect.valid ?? true) || (!!old?.valid && !result.valid);
    const unexpectedReadability = readable !== (expect.readable ?? true) || (!!old?.readable && !readable);
    const unexpectedWarnings = expect.noWarnings === true && warnings.length > 0;
    const passed = !unexpectedValidity && !unexpectedReadability && !unexpectedWarnings &&
      !addedErrors.length && !addedWarnings.length && !missingErrors.length && !missingWarnings.length;
    cases.push({ ...entry, passed, addedErrors, addedWarnings, missingErrors, missingWarnings,
      unexpectedValidity, unexpectedReadability, unexpectedWarnings });
  }
  const removed = [...prior.keys()].filter((id) => !used.has(id));
  const regressions = cases.filter((c) => !c.passed).map((c) => c.id).concat(removed);
  return { passed: regressions.length === 0, regressions, removed, cases, snapshot };
}
