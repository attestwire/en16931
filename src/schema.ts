// Compact validation for the UBL 2.1 and CII D16B content models selected
// by XRechnung 3.0 and Peppol BIS Billing 3. Does not validate UBL extension payloads, xsi:type,
// attribute values, or all datatype facets. Never resolves external schemas.
import { namespaces, records, roots } from "./schema-data.js";
import type { DocumentFinding } from "./validate.js";
import type { XmlElement } from "./xml-parse.js";

interface Field {
  name: string;
  namespace: string;
  index: number;
  type: number;
  repeat: boolean;
  required: boolean;
}
interface Shape {
  kind: string;
  children: Map<string, Field>;
  required: Field[];
  attrs: Set<string>;
  mandatory: string[];
}

const cache = new Map<number, Shape>();
const ns = new Map(namespaces.map((uri, i) => [uri, i]));
const key = (e: XmlElement) => ns.get(e.namespace) + ":" + e.local;
function shape(id: number): Shape {
  const existing = cache.get(id);
  if (existing) return existing;
  const [kind = "", ...args] = records[id]!.split(" ");
  const entry: Shape = { kind, children: new Map(), required: [], attrs: new Set(), mandatory: [] };
  // Each generated sequence member uses a namespace index, a local name,
  // then ! (one), ? (optional), + (one or more), or * (zero or more).
  if (kind === "sequence" || kind === "choice") {
    for (const arg of args) {
      const [, qname, symbol, type] = /^(\d+:\w+)([!?+*])(\d+)$/.exec(arg)!;
      const [nsId, name] = qname!.split(":");
      const field = { name: name!, namespace: namespaces[Number(nsId)]!, index: entry.children.size,
        type: Number(type), repeat: symbol === "+" || symbol === "*",
        required: symbol === "!" || symbol === "+" };
      // The generated shapes have unique local names within each parent
      // (asserted in tests). Every lookup must still match the namespace.
      entry.children.set(name!, field);
      if (field.required) entry.required.push(field);
    }
  } else {
    for (const a of args) {
      const name = a.replace(/^!/, "");
      entry.attrs.add(name);
      if (a.startsWith("!")) entry.mandatory.push(name);
    }
  }
  cache.set(id, entry);
  return entry;
}

function validDate(day: string): boolean {
  const parts = /^-?([0-9]{4,})-([0-9]{2})-([0-9]{2})$/.exec(day);
  if (!parts || (parts[1]!.length > 4 && parts[1]!.startsWith("0")) || parts[1] === "0000") return false;
  const y = Number(parts[1]!.slice(-4)), m = Number(parts[2]), d = Number(parts[3]);
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  return d > 0 && d <= ([0,31,leap ? 29 : 28,31,30,31,30,31,31,30,31,30,31][m] ?? 0);
}

function validTime(t: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?$/.test(t) || /^24:00:00(?:\.0+)?$/.test(t);
}

function validValue(kind: string, raw: string): boolean {
  if (kind === "string" || kind === "token" || kind === "normalizedString") return true;
  // XML Schema collapses only space, tab, LF and CR. JavaScript trim()
  // also hides nonbreaking spaces and BOMs copied from a spreadsheet.
  let start = 0, end = raw.length;
  while (start < end && /[ \r\n\t]/.test(raw[start]!)) start++;
  while (end > start && /[ \r\n\t]/.test(raw[end-1]!)) end--;
  const t = raw.slice(start, end);
  if (kind === "decimal") return /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(t);
  if (kind === "boolean") return ["true", "false", "0", "1"].includes(t);
  if (kind === "base64Binary") {
    // Avoid an unbounded repeated regex group on multi-megabyte attachments.
    const data = t.replace(/[ \r\n\t]/g, "");
    return data.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(data) &&
      (!data.endsWith("=") || /(?:[AQgw]==|[AEIMQUYcgkosw048]=)$/.test(data));
  }
  const value = t.replace(/(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/, "");
  if (kind === "date") return validDate(value);
  if (kind === "time") return validTime(value);
  if (kind === "dateTime") {
    const at = value.indexOf("T");
    return at > 0 && validDate(value.slice(0, at)) && validTime(value.slice(at + 1));
  }
  return true;
}

const formats: Record<string,string> = {
  boolean:"true or false", decimal:"a decimal number such as 12.50", date:"a calendar date such as 2026-12-31",
  time:"a time such as 09:30:00", dateTime:"a date and time such as 2026-12-31T09:30:00", base64Binary:"base64 data",
};

// Stop at the first shape mismatch. Later diagnostics can depend on the
// missing parent or field. Business rules run independently on the model.
export function schemaError(root: XmlElement, container: string | null): DocumentFinding | undefined {
  const rule = root.local === "CrossIndustryInvoice" ? "ATW-XSD-CII-SEQUENCE" : "ATW-XSD-UBL-STRUCTURE";
  function fail(node: XmlElement, message: string, fix: string, exact = true): DocumentFinding {
    const { line, column, path } = node;
    return { rule, field: "document", severity: "fatal", message, fix, docsUrl: `https://attestwire.com/rules/${rule}`,
      location: { line, column, path, exact, ...(container ? {attachment:container} : {}) } };
  }
  function visit(node: XmlElement, id: number): DocumentFinding | undefined {
    if (!id) return; // Opaque UBL extension. Its position is still checked.
    const { kind, children, required, attrs, mandatory } = shape(id);
    const tag = node.local;
    for (const a of node.attributes) {
      if (a.qname === "xmlns" || a.namespace === "http://www.w3.org/2000/xmlns/" ||
          a.namespace === "http://www.w3.org/2001/XMLSchema-instance" &&
          ["schemaLocation","noNamespaceSchemaLocation","type"].includes(a.local)) continue;
      if (a.namespace || !attrs.has(a.local)) return fail(node,
        `An attribute on ${tag} is outside the XML schema.`,
        `Check the attributes on ${tag} at line ${node.line}. Remove unsupported attributes from the export template.`);
    }
    for (const name of mandatory) {
      if (!node.attributes.some(a => !a.namespace && a.local === name))
        return fail(node, `${tag} needs a ${name} attribute.`,
          `Add ${name} to the ${tag} start tag in your export template. Export and check again.`, false);
    }
    if (kind !== "sequence" && kind !== "choice") {
      if (node.children.length || !validValue(kind, node.text)) return fail(node,
        `${tag} has an invalid XML value.`, `Use ${formats[kind] ?? "text"} in ${tag} without child elements.`);
      return;
    }
    if (/[^ \r\n\t]/.test(node.text)) return fail(node, `${tag} requires child elements.`,
      `Move the text in ${tag} into the correct child element.`);
    if (kind === "choice" && node.children.length !== 1) return fail(node,
      `${tag} needs exactly one child element.`, `Use one of ${required.map(r=>r.name).join(" or ")} in ${tag}.`);
    let last = -1;
    // An ordered sequence can only fulfil requirements from left to right.
    // A skipped mandatory field remains the first missing one.
    let requiredIndex = 0;
    for (const child of node.children) {
      const field = children.get(child.local);
      if (!field || field.namespace !== child.namespace) return fail(child, `This element is outside the XML schema for ${tag}.`,
        `Check the element name, namespace and parent at line ${child.line}. Export and check again.`);
      // A backwards step fails immediately. Scan only on that error path
      // to preserve the more specific duplicate diagnosis when appropriate.
      if (!field.repeat && (field.index === last || (field.index < last &&
          node.children.find(c => c.local === child.local && c.namespace === child.namespace) !== child))) return fail(child,
        `${tag} allows only one ${field.name}.`,
        `Check the repeated ${field.name} at line ${child.line}. Keep the correct value and export again.`);
      if (field.index < last) return fail(child, `${field.name} is out of order in ${tag}.`,
        `Move ${field.name} to its schema position in ${tag}. Export and check again.`);
      last = field.index;
      if (field === required[requiredIndex]) requiredIndex++;
      const error = visit(child, field.type);
      if (error) return error;
    }
    const field = required[requiredIndex];
    if (kind === "sequence" && field) return fail(node,
      `${tag} needs a ${field.name} element.`,
      `Add ${field.name} inside ${tag} in the export template. Export and check again.`, false);
  }
  return visit(root, roots[key(root)] ?? 0);
}
