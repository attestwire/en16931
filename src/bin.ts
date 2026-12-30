#!/usr/bin/env node
// The `bin` entry. Everything testable is in cli.ts; this only wires it to the
// real process. The version is read from package.json at run time so the CLI
// cannot report a different version from the one npm installed.

import { readFileSync, existsSync } from "node:fs";

import { main } from "./cli.js";

const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

const color =
  Boolean(process.stdout.isTTY) && !("NO_COLOR" in process.env) && process.env.TERM !== "dumb";

const args = process.argv.slice(2);
if (args[0] === "--check-records") {
  const { checkRecords } = await import("./records-cli.js");
  process.exitCode = checkRecords(args.slice(1));
} else if (["readiness","regression","impact","migrate"].includes(args[0] ?? "") && !existsSync(args[0] ?? "")) {
  const {tools} = await import("../hosted/tools.js");
  process.exitCode = await tools(args, version);
} else if (args[0] === "--check-updates" || args[0] === "--compare") {
  // Keep network and cross-version code out of ordinary validation.
  const { upgrade } = await import("../hosted/upgrade.js");
  process.exitCode = await upgrade(args, version);
} else main(args, {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  interactive: Boolean(process.stdout.isTTY && process.stderr.isTTY && !process.env.CI),
  color,
  version,
}).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    process.stderr.write(`Internal error: ${(err as Error)?.stack ?? String(err)}\n`);
    process.exitCode = 3;
  },
);
