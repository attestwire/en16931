import { validateInput } from '@attestwire/en16931/hosted';
const invoice = {
  profile: "xrechnung-ubl",
  invoiceNumber: "2026-000142",
  issueDate: "2026-08-09",
  currency: "EUR",
  buyerReference: "04011000-1234512345-06", // Leitweg-ID
  deliveryDate: "2026-08-31",
  seller: {
    name: "Acme GmbH",
    vatId: "DE123456789",
    address: { line1: "Chausseestr. 1", city: "Berlin", postalCode: "10115", countryCode: "DE" },
    electronicAddress: { schemeId: "0204", value: "04011000-1234512345-06" },
    contact: { name: "Buchhaltung", phone: "+49 30 1234567", email: "rechnungen@acme.example" },
  },
  buyer: {
    name: "Stadt Bonn",
    address: { line1: "Berliner Platz 2", city: "Bonn", postalCode: "53111", countryCode: "DE" },
    electronicAddress: { schemeId: "0204", value: "04011000-1234512345-06" },
  },
  payment: { meansCode: "58", iban: "DE02120300000000202051" },
  lines: [
    { id: "1", description: "Consulting, August 2026", quantity: 10, unitCode: "HUR", unitPrice: 150, vatCategory: "S", vatRate: 19 },
  ],
};

const args = process.argv.slice(2);
const mode = args[0];
const command = 'node node_modules/@attestwire/en16931/examples/native/first-check.mjs';
const signup = 'https://attestwire.com/pricing?via=npm_readme&utm_source=npm_readme&utm_campaign=npm_direct#keyform';
async function main() {
  if (args.length > 1 || (mode && !['--local','--use-key'].includes(mode))) {
    throw new Error('Run without options for the shared demo, or select either --local or --use-key.');
  }
  if (mode === '--local') {
    const local = await import('@attestwire/en16931');
    const result = local.validateInput(invoice);
    console.log('Local check. Nothing was sent.', {valid:result.valid, errors:result.errors});
    if (!result.valid) process.exitCode=1;
    return;
  }
  const personal = mode === '--use-key';
  const apiKey = personal ? process.env.ATTESTWIRE_API_KEY?.trim() : 'demo';
  if (!apiKey || (personal && apiKey === 'demo')) {
    throw new Error('Set ATTESTWIRE_API_KEY to your own key before you use --use-key. No request was sent.');
  }
  try {
    const result = await validateInput(invoice, {apiKey});
    console.log({valid:result.valid, ruleset:result.provenance.ruleset, errors:result.errors});
    if (!result.valid) process.exitCode=1;
  } catch (error) {
    if (error.status === 429 && error.details?.error === 'rate_limited') {
      const wait = Number(error.retryAfter);
      throw new Error(Number.isSafeInteger(wait) && wait>0
        ? 'Too many requests. Try again in '+wait+(wait===1?' second.':' seconds.')
        : 'Too many requests. Wait a moment before you try again.');
    }
    if (!personal && error.status === 429 && error.details?.error === 'quota_exceeded') {
      throw new Error('This network has reached today’s demo limit. Try again at 00:00 UTC. This attempt used no documents.\n'+
        'Check the example offline now with '+command+' --local\n'+
        'For your own allowance, get a free API key at '+signup);
    }
    if (personal && error.status === 429 && error.details?.error === 'quota_exceeded') {
      throw new Error('You’ve reached your account limit. Check your remaining allowances at https://attestwire.com/pricing#upgrade');
    }
    if (error.status === 401) throw new Error('Check the key in ATTESTWIRE_API_KEY and try again.');
    throw new Error('We couldn’t confirm the result. '+(personal?'Check your usage before retrying.':'Try the local example with --local.'));
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
