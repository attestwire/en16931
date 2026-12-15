#!/usr/bin/env node
// Print the GitHub release title and notes for one version, as JSON
// ({ "title": ..., "body": ... }).
//
//   node scripts/release-notes.mjs 0.15.0 "<summary>"
//
// The summary is the mirror commit's subject without its "X.Y.Z — " prefix
// (the CHANGELOG headline, or the monorepo release title). The title is
// "vX.Y.Z — " plus the summary's first sentence, shortened at a clause
// boundary when it would not fit a heading. The notes are the version's
// CHANGELOG section with the hard-wrapped lines joined, because GitHub renders
// every newline in a release body as a line break.
//
// Used by .github/workflows/publish.yml after npm publish, and to backfill
// releases that predate that step.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MAX_TITLE = 90;
const PACKAGE = "@attestwire/en16931";

export function releaseTitle(version, summary) {
  let s = summary.replace(/^v?\d+\.\d+\.\d+\s+—\s+/, "").replace(/\s+/g, " ").trim();
  s = s.split(/(?<=[^.]\.)\s+(?=[A-Z`])/)[0].replace(/\.$/, "");
  if (s.length > MAX_TITLE) {
    const head = s.slice(0, MAX_TITLE);
    const clause = Math.max(head.lastIndexOf(": "), head.lastIndexOf("; "), head.lastIndexOf(" — "));
    s = clause > 30 ? head.slice(0, clause) : head.slice(0, head.lastIndexOf(" ")).replace(/[,;:]$/, "") + "…";
  }
  return `v${version} — ${s[0].toUpperCase()}${s.slice(1)}`;
}

export function changelogSection(changelog, version) {
  const heading = new RegExp(`^## \\[${version.replace(/\./g, "\\.")}\\] — (\\d{4}-\\d{2}-\\d{2})`, "m");
  const m = heading.exec(changelog);
  if (!m) throw new Error(`CHANGELOG.md has no dated entry for ${version}`);
  const rest = changelog.slice(m.index + m[0].length);
  const next = rest.search(/^## \[/m);
  return { date: m[1], text: (next < 0 ? rest : rest.slice(0, next)).trim() };
}

// Join hard-wrapped lines back into paragraphs and list items. Leaves code
// fences, tables, headings and blank lines as they are.
export function unwrap(markdown) {
  const out = [];
  let fenced = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const prev = out.length ? out[out.length - 1] : "";
    const startsBlock =
      fenced || /^\s*```/.test(line) || line.trim() === "" ||
      /^\s*([-*+]|\d+\.)\s/.test(line) || /^\s*(#|\||>)/.test(line);
    const prevJoinable =
      prev.trim() !== "" && !/^\s*```/.test(prev) && !/^\s*(#|\|)/.test(prev);
    if (!startsBlock && prevJoinable && out.length && !fenced) {
      out[out.length - 1] = `${prev} ${line.trim()}`;
    } else {
      out.push(line);
    }
  }
  return out.join("\n");
}

export function releaseNotes(changelog, version, summary) {
  const { date, text } = changelogSection(changelog, version);
  const npm = `https://www.npmjs.com/package/${PACKAGE}/v/${version}`;
  const body = `Released ${date} · [${PACKAGE}@${version} on npm](${npm})\n\n${unwrap(text)}\n`;
  return { title: releaseTitle(version, summary), body };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, summary, changelogPath = "CHANGELOG.md"] = process.argv.slice(2);
  if (!version || !summary) {
    console.error('usage: release-notes.mjs X.Y.Z "<summary>" [CHANGELOG.md]');
    process.exit(2);
  }
  process.stdout.write(JSON.stringify(releaseNotes(readFileSync(changelogPath, "utf8"), version, summary)));
}
