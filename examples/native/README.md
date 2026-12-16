# Validate a real E-Invoice-EU and pdf-lib workflow

Use Node 22 or later for this example. Put [run.mjs](./run.mjs) and [invoice.mjs](./invoice.mjs) together in a new directory, then run

```sh
npm install @attestwire/en16931 @e-invoice-eu/core pdf-lib
node run.mjs
```

The example creates a fictional invoice, draws a PDF, generates a Factur-X file, checks it, reopens it with pdf-lib and checks that snapshot too. It leaves your files untouched. The default run stays local. The Attestwire check covers the embedded XML and supported container findings. Use independent verification for PDF/A conformance.

To send the synthetic example to Attestwire twice, set `ATTESTWIRE_API_KEY` on your server and run `node run.mjs --managed`. Both completed checks count against your allowance. A production application normally checks once, after its last edit. Avoid saving or rewriting a signed PDF. Validate the original bytes directly.

The integration test uses the same real libraries with a simulated Attestwire endpoint. Run `node --test integration.mjs` from this directory with [integration.mjs](./integration.mjs) present.
