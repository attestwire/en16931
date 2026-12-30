/**
 * Minimal, hardened XML reader for the UBL subset.
 *
 * This package ships with zero runtime dependencies, so it cannot pull in a
 * general XML parser — and it should not want to. A general parser accepts far
 * more than UBL needs (DTDs, entities, mixed content, notations), and every one
 * of those features is an attack surface when the document comes from a third
 * party.
 *
 * What this reader accepts:
 *   - one root element, with nested elements, attributes and text
 *   - namespace declarations (`xmlns` and `xmlns:prefix`), resolved to URIs
 *   - the five predefined entities (`&amp; &lt; &gt; &quot; &apos;`) and
 *     numeric character references
 *   - CDATA sections, comments and processing instructions
 *
 * What it refuses, loudly:
 *   - any document containing `<!DOCTYPE` or `<!ENTITY`
 *   - any entity reference that is not one of the five predefined ones
 *   - documents deeper, longer or larger than the limits below
 *   - mixed content: an element with both child elements and text
 *
 * Refusing is deliberate. A parser that guesses at a construct it does not
 * understand produces a wrong invoice, and a wrong invoice is a tax problem.
 */

import { namespaces } from "./schema-data.js";

/** Base class for every failure this reader and the UBL mapper raise. */
export class ParseError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

/** The document is not well-formed XML, or uses a construct outside the subset. */
export class XmlSyntaxError extends ParseError {}

/**
 * The document tripped one of the limits that exist to stop a hostile file
 * from exhausting memory or CPU. Never a comment on the invoice itself.
 */
export class XmlSecurityError extends ParseError {}

/** Limits applied to every parse. All are caller-overridable. */
export interface XmlLimits {
  /**
   * Maximum length of the input, in characters (UTF-16 code units).
   *
   * Stops a very large upload from being turned into an even larger object
   * graph before anything can reject it.
   *
   * ⚠ RAISED FROM 400,000 TO 8,000,000 IN 0.7.3, and the reason is that the
   * old number refused documents the official validators accept. The benchmark
   * against KoSIT and the CEN schematrons (2026-08-16) found five: four
   * documents from the KoSIT XRechnung test suite at 420–436 KB, and the
   * ConnectingEurope CEN example `FT G2G_TD01 con Allegato, Bonifico e Split
   * Payment.xml` at 3.29 MB. KoSIT validates all five. "We refuse a document
   * the regulator's own validator validates" is not a defensible answer from a
   * compliance engine, and there was no DoS argument left to make at that size:
   *
   *   - The 3.29 MB document is one embedded attachment (BT-125, a base64
   *     `cbc:EmbeddedDocumentBinaryObject`), not a large tree. Measured: 12 ms
   *     to parse, 0.4 MB retained. The memory arithmetic below never applied
   *     to it at all — a big text node is one string, not a hundred thousand
   *     objects — so the character cap was rejecting it for a cost it does not
   *     have.
   *   - `maxElements` is the limit that actually bounds retention, and it is
   *     independent of this one. Fifty thousand elements at 250–400 bytes each
   *     is 12–20 MB whatever the character count, and the counter refuses at
   *     element 50,001, before the rest of the document is read.
   *
   * So the character cap's real job is bounding the raw source string and the
   * slices taken out of it, and 8,000,000 characters is 16 MB of UTF-16.
   * Measured worst case at the new default, on Node 25: a document holding the
   * maximum permitted element count followed by one 8 MB text node parses in
   * 35 ms and retains 16.3 MB. That is a quarter of the 128 MB a Cloudflare
   * Workers isolate is allowed, with `maxElements` still holding the tree
   * side down.
   *
   * For scale, the largest official test document anywhere in the benchmark
   * corpus is that 3.29 MB one; the largest fixture in this repository is
   * under 10 KB, and an invoice with a thousand line items lands around 300 KB.
   * The historical measurement that produced the 400,000 default — 10,000,000
   * characters retaining about 81 MB of heap and 306 MB of RSS — was taken on a
   * document made entirely of legal elements, which `maxElements` now refuses
   * outright at element 50,001.
   */
  maxCharacters: number;
  /**
   * Maximum element nesting depth.
   *
   * Stops the "deeply nested elements" denial of service, where a file of a
   * few kilobytes holds hundreds of thousands of open tags. UBL 2.1 invoices
   * nest about eight levels deep; 100 leaves room for an unusual document and
   * still fails long before any stack or allocator does.
   */
  maxDepth: number;
  /**
   * Maximum number of elements in the document.
   *
   * A second, independent ceiling: a flat document of millions of tiny
   * elements passes both the size and the depth check but still builds an
   * object per element. At roughly 250–400 bytes retained per element, 50,000
   * elements is about 12–20 MB — comfortable inside a 128 MB isolate, and far
   * more than an invoice needs (a UBL line item is about twenty elements, so
   * this is a thousand-line invoice with room to spare).
   */
  maxElements: number;
  /**
   * Maximum number of attributes on a single element.
   *
   * Namespace declarations are attributes, and each one enters the in-scope
   * namespace map. Without a cap, a root element carrying tens of thousands of
   * `xmlns:` declarations builds a map that every descendant lookup walks.
   * A UBL or CII root declares under a dozen; 256 is generous.
   */
  maxAttributes: number;
}

export const DEFAULT_XML_LIMITS: XmlLimits = {
  maxCharacters: 8_000_000,
  maxDepth: 100,
  maxElements: 50_000,
  maxAttributes: 256,
};

export interface XmlAttribute {
  /**
   * Namespace URI. Empty for an unprefixed attribute: unlike elements,
   * unprefixed attributes are never in the default namespace.
   */
  namespace: string;
  local: string;
  /** The name exactly as written, prefix included. */
  qname: string;
  value: string;
}

export interface XmlElement {
  /** Namespace URI, resolved from the prefix (or the default declaration). */
  namespace: string;
  /** Local name, prefix stripped. */
  local: string;
  /** The name exactly as written, prefix included. */
  qname: string;
  /** Path from the root, with a `[n]` index on repeated siblings. */
  path: string;
  /**
   * Where the start tag's `<` is, 1-based, so a finding can point at the line
   * a person opens the file to. The column counts UTF-16 code units, which is
   * what SARIF and most editors assume. A byte order mark is not counted.
   */
  line: number;
  column: number;
  attributes: XmlAttribute[];
  children: XmlElement[];
  /**
   * Text content, verbatim and entity-decoded. Only meaningful for an element
   * with no children — mixed content is rejected, and for a container this is
   * the (ignored) whitespace between its children.
   */
  text: string;
}

/** Attribute lookup by namespace and local name. */
export function attr(
  el: XmlElement,
  local: string,
  namespace = "",
): string | undefined {
  for (const a of el.attributes) {
    if (a.local === local && a.namespace === namespace) return a.value;
  }
  return undefined;
}

// XML 1.0 (fifth edition) NCName. A qualified name can have one colon
// between two such names. The sticky matcher consumes only the next name.
const startChars = "[A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}]";
const ncName = new RegExp(startChars + "(?:" + startChars + "|[.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040-])*", "uy");
const xmlSpace = /[ \t\r\n]/;
const nonSpace = /[^ \t\r\n]/;
const declaration = /^xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(['"])1\.[01]\1(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(['"])[A-Za-z][A-Za-z0-9._-]*\2)?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(['"])(?:yes|no)\3)?[ \t\r\n]*$/;

/**
 * Characters XML 1.0 does not permit at all. They cannot be escaped, so a
 * document containing one is not well-formed however it was produced. Checked
 * on decoded text and attribute values, which is also where a numeric
 * character reference to a control character would land.
 */
// eslint-disable-next-line no-control-regex
const ILLEGAL_XML_CHARS = /[\ud800-\udfff\x00-\x08\x0B\x0C\x0E-\x1F￾￿]/u;

// Reuse the exact constants compared by the readers and document rules.
// Unknown namespace URIs are preserved, never added to this map.
const knownNamespaces = new Map(namespaces.map(uri => [uri, uri]));
const XMLNS_URI = "http://www.w3.org/2000/xmlns/";
const XML_URI = "http://www.w3.org/XML/1998/namespace";

interface Frame {
  el: XmlElement;
  /**
   * prefix → namespace URI, with "" holding the default namespace.
   *
   * Null-prototype, and chained to the parent's map with `Object.create`
   * rather than copied. Chaining keeps declaring a prefix O(1) instead of
   * O(declarations in scope); the null root keeps `Object.prototype` members
   * (`constructor`, `toString`, …) from resolving as if they were declared
   * namespace prefixes.
   */
  nsMap: Record<string, string>;
  /**
   * qname → number of children seen so far with that name, so the `[n]` path
   * index is O(1) per element instead of a rescan of every sibling.
   */
  counts?: Map<string, number>;
  prefix?: string;
  // Keep the first segment on the element. Concatenate split text once.
  text?: string[];
}

/** A namespace map with no prototype at all — see {@link Frame.nsMap}. */
function emptyNsMap(): Record<string, string> {
  const map: Record<string, string> = Object.create(null);
  map[""] = "";
  map["xml"] = XML_URI;
  return map;
}

/**
 * Parse a UBL-shaped XML document into a tree.
 *
 * @throws {XmlSecurityError} on a DOCTYPE, a non-predefined entity, or a
 *   document over any of the limits.
 * @throws {XmlSyntaxError} on anything that is not well-formed, or that uses a
 *   construct outside the accepted subset.
 */
export function parseXml(
  source: string,
  limits: Partial<XmlLimits> = {},
): XmlElement {
  return readTree(source, limits, false);
}

// Validation holds the tree privately until its single model reader exits.
// Its consumed/visited flags can live on each node rather than in two
// temporary WeakSets. Public parseXml trees keep their original shape.
export function parseValidationXml(source: string, limits: Partial<XmlLimits> = {}): XmlElement {
  return readTree(source, limits, true);
}

export const readFlags = Symbol("reader");
export type ReaderNode = XmlElement & { [readFlags]?: number };
function readTree(source: string, limits: Partial<XmlLimits>, internal: boolean): XmlElement {
  const lim: XmlLimits = { ...DEFAULT_XML_LIMITS, ...limits };

  if (typeof source !== "string") {
    throw new XmlSyntaxError(
      "xml_not_a_string",
      "Expected the XML document as a string.",
    );
  }

  // Defence: input size cap. Refuses a hostile or accidental upload before any
  // allocation, rather than running out of memory building the tree.
  if (source.length > lim.maxCharacters) {
    throw new XmlSecurityError(
      "xml_too_large",
      `The document is ${source.length} characters, over the ${lim.maxCharacters} ` +
        `character limit. Raise it with the maxCharacters option if you really do ` +
        `need to parse a document this size, or check that you are not passing a ` +
        `whole archive where one invoice was expected.`,
    );
  }

  // Defence against XXE and against billion-laughs style entity expansion: no
  // DTD is processed at all, and a document that carries one is refused rather
  // than parsed with the declarations ignored. Ignoring them would silently
  // change the meaning of every entity reference in the body. The check runs on
  // the raw text, so it also fires for a DOCTYPE hidden inside a CDATA section
  // — a false positive we accept, because no invoice needs one.
  const declarations = source.includes("<!");
  const doctypeAt = declarations ? source.indexOf("<!DOCTYPE") : -1;
  if (doctypeAt >= 0) {
    throw new XmlSecurityError(
      "xml_doctype_forbidden",
      "This document contains a DOCTYPE declaration, which this parser refuses to " +
        "process. A DTD can declare external entities (the XXE attack, which reads " +
        "local files or makes network requests) and nested internal entities (the " +
        "billion-laughs attack, which exhausts memory). No EN 16931 invoice needs a " +
        "DOCTYPE. Remove the declaration and parse the document again.",
    );
  }
  const entityAt = declarations ? source.indexOf("<!ENTITY") : -1;
  if (entityAt >= 0) {
    throw new XmlSecurityError(
      "xml_entity_declaration_forbidden",
      "This document declares an XML entity. Custom entities are never expanded by " +
        "this parser, because entity expansion is how the billion-laughs denial of " +
        "service works. Remove the declaration.",
    );
  }

  let i = 0;
  // A byte order mark is legal and invisible; drop it rather than treating it
  // as text before the root element.
  if (source.charCodeAt(0) === 0xfeff) i = 1;

  // The parser never exposes its stack frames. One frame per depth
  // suffices, provided every field is reset before opening a sibling.
  const frames: Frame[] = [];
  const stack: Frame[] = [];
  // Private trees are read-only after parsing. Share empty lists only
  // inside this call and detach children before the first insertion.
  // Public parseXml callers always get independent, mutable arrays.
  const emptyChildren: XmlElement[] = [];
  const emptyAttrs: XmlAttribute[] = [];
  let root: XmlElement | undefined;
  let elementCount = 0;

  // A fixed vocabulary repeats down each line. Keep bounded, per-parse
  // resolved names, keyed by the exact namespace scope in which they occur.
  const names = new Map<string, { scope: Frame["nsMap"]; ns: string; local: string; name: string }>();

  // Line and column of an offset. Elements are met in document order, so the
  // scan only ever moves forward and the whole document is walked once: O(n)
  // in total, not O(n) per element. A line ends at LF, CRLF or a lone CR, as
  // XML 1.0 section 2.11 and every editor have it: a file saved with classic
  // Mac line endings is not one long line.
  // Keep the end of the next line break. A single forward scan avoids
  // rescanning long lines, even when a producer omits line breaks entirely.
  const breaks = /\r\n?|\n/g;
  const cr = source.includes("\r");
  function nextBreak(offset: number): number {
    if (cr) return breaks.test(source) ? breaks.lastIndex : Infinity;
    const at = source.indexOf("\n", offset);
    return at < 0 ? Infinity : at + 1;
  }
  let nextLine = nextBreak(0);
  let lineNo = 1;
  let lineStart = i;

  const fail = (code: string, message: string): never => {
    throw new XmlSyntaxError(code, `${message} (at character ${i})`);
  };

  const readPart = () => {
    ncName.lastIndex = i;
    if (!ncName.test(source)) fail("xml_bad_name", "Expected an XML name");
    i = ncName.lastIndex;
  };
  const readName = (): string => {
    const start = i;
    readPart();
    if (source[i] === ":") {
      i++;
      readPart();
      if (source[i] === ":") fail("xml_bad_name", "A qualified name may contain at most one colon");
    }
    return source.slice(start, i);
  };
  const skipSpace = (): void => {
    while (i < source.length) {
      const code = source.charCodeAt(i);
      if (code !== 32 && code !== 9 && code !== 10 && code !== 13) break;
      i++;
    }
  };
  const decode = (raw: string, where: string): string => {
    const decoded = raw.includes("&") ? decodeEntities(raw, where) : raw;
    if (ILLEGAL_XML_CHARS.test(decoded)) {
      throw new XmlSyntaxError(
        "xml_illegal_character",
        `${where} contains a control character that XML 1.0 does not permit. ` +
          `Such a character cannot be escaped: the document is not well-formed.`,
      );
    }
    return decoded;
  };

  const resolve = (name: string, forAttribute: boolean, nsMap: Frame["nsMap"]): [string, string] => {
    const colon = name.indexOf(":");
    if (colon < 0) {
      // An unprefixed attribute is in no namespace; an unprefixed element is
      // in the default namespace.
      return [forAttribute ? "" : (nsMap[""] ?? ""), name];
    }
    const prefix = name.slice(0, colon);
    const local = name.slice(colon + 1);
    if (prefix === "xmlns") {
      if (!forAttribute) fail("xml_bad_namespace", "Only namespace declarations can use the xmlns prefix");
      return [XMLNS_URI, local];
    }
    const uri = nsMap[prefix];
    if (uri === undefined) {
      fail(
        "xml_unbound_prefix",
        `The namespace prefix "${prefix}" is used but never declared`,
      );
    }
    return [uri!, local];
  };


  const current = (): Frame | undefined => stack[stack.length - 1];

  while (i < source.length) {
    const lt = source.indexOf("<", i);

    if (lt < 0) {
      // Trailing text after the last tag.
      const rest = source.slice(i);
      if (nonSpace.test(rest)) {
        fail("xml_text_outside_root", "Text after the root element");
      }
      break;
    }

    if (lt > i) {
      const raw = source.slice(i, lt);
      const frame = current();
      if (!frame) {
        if (nonSpace.test(raw)) {
          fail("xml_text_outside_root", "Text outside the root element");
        }
      } else if (!frame.el.text && (frame.el.children.length > 0 ||
          (source[lt + 1] !== "/" && source[lt + 1] !== "!" && source[lt + 1] !== "?")) &&
          !nonSpace.test(raw)) {
        // Leading indentation in containers is discarded by closeFrame.
        // Keep leaf whitespace and mixed content unchanged.
      } else {
        if (raw.includes("]]>")) fail("xml_bad_text", "Escape the closing CDATA delimiter in ordinary text");
        appendText(frame, decode(raw, `The content of <${frame.el.qname}>`));
      }
      i = lt;
    }

    // --- comment ------------------------------------------------------------
    if (source.startsWith("<!--", i)) {
      const end = source.indexOf("-->", i + 4);
      if (end < 0) fail("xml_unterminated_comment", "Unterminated comment");
      // XML 1.0 forbids the literal string "--" anywhere inside a comment.
      // "-->" is the only terminator there is, so a comment carrying "--" has
      // no single reading: a writer who meant it as text and a reader who takes
      // it as the start of the terminator disagree about where the comment ends
      // — and therefore about how much of the document is markup. Refusing is
      // the only answer that cannot silently drop or resurrect content.
      const body = source.slice(i + 4, end);
      const dashes = body.indexOf("--");
      if (dashes >= 0) {
        fail(
          "xml_bad_comment",
          `A comment contains "--" ${dashes + 4} characters in, which XML 1.0 does ` +
            `not permit anywhere inside a comment`,
        );
      }
      // The same rule seen from the other end: a comment may not finish with a
      // hyphen, because that writes the close as "--->". Single hyphens
      // separated by other characters are legal and stay legal — "<!-- a- -b -->"
      // parses.
      if (body.endsWith("-")) {
        fail(
          "xml_bad_comment",
          `A comment ends "--->" ${body.length + 4} characters in; a comment may not ` +
            `end with a hyphen`,
        );
      }
      // The Char production covers comments too: a control character here is
      // as ill-formed as one in text, and a reader that skips it would accept a
      // file that every schema validator refuses.
      if (ILLEGAL_XML_CHARS.test(body)) {
        fail("xml_illegal_character", "A comment contains a control character that XML 1.0 does not permit");
      }
      i = end + 3;
      continue;
    }

    // --- CDATA --------------------------------------------------------------
    if (source.startsWith("<![CDATA[", i)) {
      const end = source.indexOf("]]>", i + 9);
      if (end < 0) fail("xml_unterminated_cdata", "Unterminated CDATA section");
      const frame = current();
      const raw = source.slice(i + 9, end);
      if (!frame) {
        fail("xml_text_outside_root", "CDATA outside the root element");
      } else {
        // No entity decoding inside CDATA — that is what CDATA means.
        if (ILLEGAL_XML_CHARS.test(raw)) {
          throw new XmlSyntaxError(
            "xml_illegal_character",
            "A CDATA section contains a control character that XML 1.0 does not permit.",
          );
        }
        appendText(frame, raw);
      }
      i = end + 3;
      continue;
    }

    // --- processing instruction (including the XML declaration) -------------
    if (source.startsWith("<?", i)) {
      const end = source.indexOf("?>", i + 2);
      if (end < 0) {
        fail("xml_unterminated_pi", "Unterminated processing instruction");
      }
      const start = i;
      i += 2;
      readPart();
      const target = source.slice(start + 2, i);
      if (i !== end && !xmlSpace.test(source[i]!))
        fail("xml_bad_pi", "Separate the instruction name and its data with whitespace");
      if (target.toLowerCase() === "xml" &&
          (start !== (source.charCodeAt(0) === 0xfeff ? 1 : 0) || !declaration.test(source.slice(start + 2, end))))
        fail("xml_bad_declaration", "Put one XML declaration at the start of the file, with version 1.0 or 1.1 first");
      // Processing instructions are skipped, never acted on. A stylesheet PI in
      // particular must not cause this library to fetch anything. Skipped is
      // not unchecked: the same characters are forbidden here as in text.
      if (ILLEGAL_XML_CHARS.test(source.slice(start + 2, end))) {
        fail("xml_illegal_character", "A processing instruction contains a control character that XML 1.0 does not permit");
      }
      i = end + 2;
      continue;
    }

    // --- other declarations -------------------------------------------------
    if (source.startsWith("<!", i)) {
      fail(
        "xml_unsupported_declaration",
        "Unsupported markup declaration; only comments and CDATA sections are accepted",
      );
    }

    // --- end tag ------------------------------------------------------------
    if (source.startsWith("</", i)) {
      i += 2;
      // The start tag already passed the XML name checks. An exact closing
      // tag can reuse it. Leave whitespace and mismatches to the full parser.
      const open = current();
      if (open && source[i + open.el.qname.length] === ">" && source.startsWith(open.el.qname, i)) {
        i += open.el.qname.length + 1;
        stack.pop();
        closeFrame(open);
        continue;
      }
      const qname = readName();
      skipSpace();
      if (source[i] !== ">") fail("xml_bad_end_tag", "Expected '>' to close an end tag");
      i += 1;
      const frame = stack.pop();
      if (!frame) fail("xml_unbalanced", `Stray end tag </${qname}>`);
      if (frame!.el.qname !== qname) {
        fail(
          "xml_unbalanced",
          `End tag </${qname}> does not match the open element <${frame!.el.qname}>`,
        );
      }
      closeFrame(frame!);
      continue;
    }

    // --- start tag ----------------------------------------------------------
    while (nextLine <= i) {
      lineStart = nextLine;
      lineNo++;
      nextLine = nextBreak(nextLine);
    }
    const line = lineNo;
    const column = i - lineStart + 1;
    i += 1;
    // Most start tags repeat with no attributes. An exact match up to
    // the next '>' can only equal a previously checked QName if the whole
    // start tag is that name. Attribute-bearing tags always use readName.
    const endName = source.indexOf(">", i);
    const known = endName > i && endName - i <= 128 ? names.get(source.slice(i, endName)) : undefined;
    let qname = known ? known.name : readName();
    if (known) i = endName + 1;

    elementCount += 1;
    // Defence: element-count cap. A flat document of millions of empty
    // elements passes the depth check and can still exhaust memory.
    if (elementCount > lim.maxElements) {
      throw new XmlSecurityError(
        "xml_too_many_elements",
        `The document has more than ${lim.maxElements} elements. Raise the ` +
          `maxElements option if a document this large is genuinely expected.`,
      );
    }

    const parent = current();
    // Known names match a complete start tag with no attributes.
    const rawAttrs: { qname: string; value: string }[] = known ? emptyAttrs : [];
    let selfClosing = false;

    while (!known) {
      const beforeSpace = i;
      skipSpace();
      if (i >= source.length) fail("xml_unterminated_tag", "Unterminated start tag");
      if (source[i] === ">") {
        i += 1;
        break;
      }
      if (source.startsWith("/>", i)) {
        selfClosing = true;
        i += 2;
        break;
      }
      if (beforeSpace === i) fail("xml_bad_attribute", "Separate XML attributes with whitespace");
      const aname = readName();
      skipSpace();
      if (source[i] !== "=") {
        fail("xml_bad_attribute", `Attribute ${aname} has no value`);
      }
      i += 1;
      skipSpace();
      const quote = source[i];
      if (quote !== '"' && quote !== "'") {
        fail("xml_bad_attribute", `The value of ${aname} is not quoted`);
      }
      const end = source.indexOf(quote!, i + 1);
      if (end < 0) fail("xml_bad_attribute", `Unterminated value for ${aname}`);
      const raw = source.slice(i + 1, end);
      if (raw.includes("<")) {
        fail("xml_bad_attribute", `The value of ${aname} contains an unescaped '<'`);
      }
      rawAttrs.push({ qname: aname, value: decode(raw, `The value of ${aname}`) });
      // Defence: per-element attribute cap. Namespace declarations are
      // attributes, and an element carrying tens of thousands of them builds a
      // namespace map that every descendant lookup has to walk.
      if (rawAttrs.length > lim.maxAttributes) {
        throw new XmlSecurityError(
          "xml_too_many_attributes",
          `<${qname}> carries more than ${lim.maxAttributes} attributes. Raise the ` +
            `maxAttributes option only if a document this unusual is genuinely ` +
            `expected; an EN 16931 element carries a handful.`,
        );
      }
      i = end + 1;
    }

    // Namespace declarations first: an element's own prefix may be declared on
    // the element itself.
    let nsMap = parent ? parent.nsMap : emptyNsMap();
    let declared = false;
    for (const a of rawAttrs) {
      const isDefault = a.qname === "xmlns";
      const isPrefixed = a.qname.startsWith("xmlns:");
      if (!isDefault && !isPrefixed) continue;
      if (!declared) {
        // Chain, do not copy: copying the inherited map on every element that
        // declares a prefix is quadratic in the number of declarations in
        // scope. `Object.create` is O(1) and lookups still find inherited
        // prefixes, because the whole chain is ours and bottoms out at a
        // null-prototype map.
        nsMap = Object.create(nsMap) as Record<string, string>;
        declared = true;
      }
      const prefix = isDefault ? "" : a.qname.slice(6);
      if (isPrefixed && a.value === "") {
        fail("xml_bad_namespace", `Cannot undeclare the prefix ${prefix}`);
      }
      if (prefix === "xmlns" || a.value === XMLNS_URI || (prefix === "xml") !== (a.value === XML_URI))
        fail("xml_bad_namespace", "The xml and xmlns namespace bindings are reserved");
      if (/[ \r\n\t]/.test(a.value)) fail("xml_bad_namespace", "Namespace names cannot contain spaces");
      nsMap[prefix] = knownNamespaces.get(a.value) ?? a.value;
    }

    let entry = known ?? names.get(qname);
    if (entry === undefined || entry.scope !== nsMap) {
      const [ns, local] = resolve(qname, false, nsMap);
      entry = { scope: nsMap, ns, local, name: qname };
      if (names.size < 512) names.set(qname, entry);
    }
    const { ns, local } = entry;
    qname = entry.name;
    const attributes: XmlAttribute[] = rawAttrs.length === 0 ? (internal ? emptyAttrs : []) : rawAttrs.map((a) => {
      const [ans, alocal] = resolve(a.qname, true, nsMap);
      return { namespace: ans, local: alocal, qname: a.qname, value: a.value };
    });

    // XML 1.0 well-formedness: no element may carry the same attribute twice.
    // "The same" is the expanded name — namespace URI plus local name — not the
    // text as written, so `a:x` and `b:x` are one attribute written twice when
    // both prefixes are bound to one URI, while the same local name under two
    // genuinely different namespaces is legal and stays accepted. That is why
    // this runs here rather than over `rawAttrs`: only after `resolve` is the
    // namespace context of this element known.
    //
    // Accepting a duplicate is not a cosmetic fault. `attr()` returns the first
    // match, so a document stating two different @currencyID or @schemeID values
    // on one element would be read by position, and whichever value lost is
    // gone from the invoice with nothing raised.
    if (attributes.length > 1) {
      const seen = new Map<string, string>();
      for (const a of attributes) {
        // NUL separates the two halves unambiguously: it is refused as an illegal
        // character everywhere else, so it cannot be smuggled into a namespace URI
        // to forge or hide a collision.
        const key = `${a.namespace}\u0000${a.local}`;
        const first = seen.get(key);
        if (first !== undefined) {
          fail(
            "xml_duplicate_attribute",
            first === a.qname
              ? `<${qname}> carries the attribute ${a.qname} twice`
              : `<${qname}> carries both ${first} and ${a.qname}, which are the same ` +
                  `attribute once their prefixes are resolved`,
          );
        }
        seen.set(key, a.qname);
      }
    }

    // The `[n]` index counts preceding siblings of the same name. Counting them
    // by rescanning `parent.el.children` is O(siblings) per element and so
    // quadratic over the document: a flat 200,000-element file took over two
    // minutes, entirely inside this one line, and no cap bounded it because
    // maxElements is only checked once the element is already being built.
    // A per-frame tally is O(1) and produces byte-identical paths.
    // Scan at most six children. Build one index for wider containers,
    // including all earlier children so paths remain stable at the switch.
    let sameName = 0;
    // Only parents with at least two children need a tally.
    if (parent && parent.el.children.length) {
      const siblings = parent.el.children;
      if (siblings.length <= 6) {
        for (const sibling of siblings) if (sibling.qname === qname) sameName++;
      } else {
        let counts = parent.counts;
        if (!counts) {
          parent.counts = counts = new Map();
          for (const sibling of siblings) counts.set(sibling.qname, (counts.get(sibling.qname) ?? 0) + 1);
        }
        sameName = counts.get(qname) ?? 0;
        counts.set(qname, sameName + 1);
      }
    }
    const step = sameName > 0 ? `${qname}[${sameName + 1}]` : qname;
    const path = parent ? (parent.prefix ??= parent.el.path + "/") + step : `/${qname}`;

    const el: ReaderNode = internal
      ? { namespace: ns, local, qname, path, line, column, attributes, children: emptyChildren, text: "", [readFlags]: 0 }
      : { namespace: ns, local, qname, path, line, column, attributes, children: [], text: "" };

    if (parent) {
      if (parent.el.children === emptyChildren) parent.el.children = [el];
      else parent.el.children.push(el);
    } else if (root) {
      fail("xml_multiple_roots", "A document may have only one root element");
    } else {
      root = el;
    }

    // Defence: nesting depth cap. Without it, a few kilobytes of open tags
    // build a tree hundreds of thousands of levels deep and any recursive
    // consumer of it overflows the stack.
    if (stack.length + 1 > lim.maxDepth) {
      throw new XmlSecurityError(
        "xml_too_deep",
        `The document nests more than ${lim.maxDepth} elements deep. A UBL invoice ` +
          `nests about eight levels; a document this deep is either broken or ` +
          `hostile. Raise the maxDepth option only if you know why it is that deep.`,
      );
    }

    if (selfClosing) {
      continue;
    }

    const frame = frames[stack.length] ??= { el, nsMap };
    frame.el = el;
    frame.nsMap = nsMap;
    frame.counts = undefined;
    frame.text = undefined;
    frame.prefix = undefined;
    stack.push(frame);
  }

  if (stack.length > 0) {
    throw new XmlSyntaxError(
      "xml_unbalanced",
      `The document ends while <${stack[stack.length - 1]!.el.qname}> is still open.`,
    );
  }
  if (!root) {
    throw new XmlSyntaxError(
      "xml_no_root",
      "The document contains no root element.",
    );
  }
  return root;
}

function appendText(frame: Frame, value: string): void {
  if (!frame.el.text) frame.el.text = value;
  else (frame.text ??= [frame.el.text]).push(value);
}

function closeFrame(frame: Frame): void {
  const text = frame.text ? frame.text.join("") : frame.el.text;
  if (frame.el.children.length > 0) {
    if (nonSpace.test(text)) {
      throw new XmlSyntaxError(
        "xml_mixed_content",
        `<${frame.el.qname}> holds both child elements and text ("${text.trim().slice(0, 40)}"). ` +
          `UBL never mixes the two, so this parser refuses the document rather than ` +
          `guessing which of the two carries the value.`,
      );
    }
    frame.el.text = "";
    return;
  }
  frame.el.text = text;
}

/**
 * The five predefined entities, and nothing else.
 *
 * Null-prototype on purpose. As an object literal this table also answered to
 * every member of `Object.prototype`: `&constructor;` resolved to the `Object`
 * constructor and was substituted into the document as the string
 * `"function Object() { [native code] }"`, so an invoice number written
 * `&constructor;` parsed, validated and was billed for without a single
 * finding. `&toString;`, `&valueOf;` and `&__proto__;` did the same. Every one
 * of those names is short enough to pass the length guard in `decodeEntities`.
 */
const PREDEFINED: Record<string, string> = Object.assign(
  Object.create(null) as Record<string, string>,
  {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
  },
);

/**
 * Decode the five predefined entities and numeric character references.
 *
 * Every other entity reference is refused. Custom entities are what the
 * billion-laughs attack expands, and external entities are what XXE
 * dereferences; neither is decoded here, and neither is quietly dropped —
 * dropping one would change the text of a tax document without saying so.
 *
 * Numeric character references are safe to expand: each produces exactly one
 * character and cannot refer to another reference, so there is no expansion to
 * run away.
 */
function decodeEntities(raw: string, where: string): string {
  let out = "";
  let i = 0;
  for (;;) {
    const amp = raw.indexOf("&", i);
    if (amp < 0) {
      out += raw.slice(i);
      return out;
    }
    out += raw.slice(i, amp);
    const semi = raw.indexOf(";", amp + 1);
    // A reference longer than this is not one of ours and not a code point.
    if (semi < 0 || semi - amp > 12) {
      throw new XmlSyntaxError(
        "xml_bare_ampersand",
        `${where} contains a bare "&". In XML it must be written "&amp;".`,
      );
    }
    const name = raw.slice(amp + 1, semi);
    out += resolveEntity(name, where);
    i = semi + 1;
  }
}

function resolveEntity(name: string, where: string): string {
  // Own-property check as well as the null prototype: two independent guards,
  // because getting this wrong substitutes attacker-chosen text into a tax
  // document without raising anything.
  if (Object.hasOwn(PREDEFINED, name)) return PREDEFINED[name]!;

  if (name.startsWith("#")) {
    const hex = name[1] === "x";
    const digits = hex ? name.slice(2) : name.slice(1);
    if (digits === "" || !/^[0-9a-fA-F]+$/.test(digits) || (!hex && !/^[0-9]+$/.test(digits))) {
      throw new XmlSyntaxError(
        "xml_bad_character_reference",
        `${where} contains the malformed character reference "&${name};".`,
      );
    }
    const code = Number.parseInt(digits, hex ? 16 : 10);
    if (
      !Number.isFinite(code) ||
      code > 0x10ffff ||
      (code >= 0xd800 && code <= 0xdfff)
    ) {
      throw new XmlSyntaxError(
        "xml_bad_character_reference",
        `${where} contains the character reference "&${name};", which is not a ` +
          `valid Unicode code point.`,
      );
    }
    return String.fromCodePoint(code);
  }

  throw new XmlSecurityError(
    "xml_entity_forbidden",
    `${where} refers to the entity "&${name};". Only the five predefined entities ` +
      `(&amp; &lt; &gt; &quot; &apos;) and numeric character references are decoded. ` +
      `Custom entities are refused because expanding them is how the billion-laughs ` +
      `denial of service works, and because an external entity would read a local ` +
      `file or make a network request (the XXE attack).`,
  );
}

/** First child element with this namespace and local name. */
export function firstChild(
  el: XmlElement,
  namespace: string,
  local: string,
): XmlElement | undefined {
  for (const c of el.children) if (c.local === local && c.namespace === namespace) return c;
}

/** Every child element with this namespace and local name, in document order. */
export function childrenNamed(
  el: XmlElement,
  namespace: string,
  local: string,
): XmlElement[] {
  const result: XmlElement[] = [];
  for (const c of el.children) if (c.local === local && c.namespace === namespace) result.push(c);
  return result;
}
