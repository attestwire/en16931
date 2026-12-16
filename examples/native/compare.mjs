// Explicit one-file comparison. Never print the key, invoice or finding values.
import { readFile } from 'node:fs/promises';
import { compareValidation } from '@attestwire/en16931/hosted';

if (!process.env.ATTESTWIRE_API_KEY || process.argv.length !== 3) {
  console.error('Set ATTESTWIRE_API_KEY and pass one XML or hybrid PDF file. This sends the file to Attestwire for one managed check.');
  process.exitCode = 2;
} else {
  try {
    const { local, hosted, sameVerdict } = await compareValidation(await readFile(process.argv[2]));
    console.log(JSON.stringify({ local, managed: { valid: hosted.valid, ruleset: hosted.provenance.ruleset,
      rules: [...new Set(hosted.errors.map(e => e.rule))].sort() }, sameVerdict }, null, 2));
    if (!sameVerdict || !hosted.valid) process.exitCode = 1;
  } catch {
    console.error('No comparison available. Check your input file, connection and API key. Review usage before retrying.');
    process.exitCode = 2;
  }
}
