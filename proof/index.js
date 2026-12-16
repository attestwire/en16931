// Local, opt-in, server-side helpers for trusted documents only.
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const script = fileURLToPath(new URL('./invoice_proof.py', import.meta.url));

async function proof(args) {
  const { stdout } = await run(process.env.ATTESTWIRE_PYTHON || 'python3', ['-I', script, ...args],
    { timeout: 380000, maxBuffer: 65536, windowsHide: true });
  return JSON.parse(stdout);
}

export function verifyInvoice(file) {
  return proof([resolve(file)]);
}

export function attachInvoice(xml, original, output) {
  return proof([resolve(xml), '--layout', resolve(original), '--output', resolve(output)]);
}
export { installFrenchRules, verifyFrenchInvoice } from './france.js';
