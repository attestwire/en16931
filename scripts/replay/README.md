# Reproduce the Attestwire 1.23.3 comparison

Before choosing a validator, check which invoice errors it missed and which examples it stopped even though the reference checks passed. You can reproduce the [comparison](https://attestwire.com/accuracy) for free with fictional invoices. Use Git, Node.js 22 and npm from a terminal. No account, API key or customer invoice is needed.

```sh
git clone --depth 1 --branch v1.23.3 https://github.com/attestwire/en16931.git
cd en16931
npm ci
npm run build
node scripts/replay/run.mjs
```

The replay uses the [fictional Dolibarr example](../../examples/native/dolibarr/fixture.json) in this checkout. It rebuilds 544 XML files in memory, verifies each file and runs both modes against the saved reference decisions. After installation the default replay works offline. A successful run prints “Every replayed outcome matched the published record.” That means you reproduced the test on these examples. Check your own invoices separately before sending them.

## Why the results can differ

All 544 decisions in each mode matched Attestwire 1.23.2. Strict mode stopped eight invoices with an unrecognised quantity unit that the XRechnung reference accepted. Check the unit against the order before correcting it.

The reference checks accepted eight CII files dated 29 February 2026. That day does not exist. Strict mode stopped those invoices. If you see this problem, check the original date, fix it in your billing software and export again.

A different buyer reference also passed in all 16 examples where we changed it. The validator cannot know which reference the customer supplied. Compare it with the order before sending.

## Compare two Attestwire versions and four other libraries

From the same directory, install the optional benchmark dependencies and run the comparison. This can take several minutes.

```sh
npm ci --prefix scripts/replay --ignore-scripts
node scripts/replay/run.mjs --all
```

This adds Attestwire 1.23.2 and four other libraries. Use the earlier release only for these fictional examples. Keep your production validator on the patched release. The output shows matching decisions, missed rejections, additional rejections, exceptions and excluded cases. An exception is a failed call and earns no agreement. An excluded case has no usable reference verdict. If a result differs, the command exits with an error and identifies the file and method. Method numbers start at zero in [the evidence file](../blind/1.23.3.json). See [scoring and settings](PROTOCOL.md).

## Verify the reference decisions independently

Install Java 17, Python 3 with lxml, Bash, curl, unzip and tar. Run the following from the same checkout.

```sh
bash scripts/replay/reference.sh
```

This downloads the pinned validators and rules, writes synthetic inputs and reports in a new temporary directory and compares all reference labels. A match prints “Reference labels matched.” The first line gives you the directory to inspect. If you already have the artifacts, set KOSIT_HOME to the folder with the standalone JAR and config directory and PEPPOL_HOME to the folder with the compiled xslt directory. Use absolute paths.

## Inspect a disagreement

Run `node scripts/replay/run.mjs --export examples-123` to write the XML into a new directory. Search [labels.json](labels.json) for the file name to see the source, edit, reference stage and codes. The same row number in the evidence file contains each library’s outcome. [The key](../reference-check.md) explains the letters.

## Rebuild the changes from source

The Node replay applies byte edits from changes.json so that XML formatting stays consistent. To check how those edits were made, use Python 3 with lxml and the [generator](generate.py). After the export above, run these commands from the checkout.

```sh
cd examples-123
python3 ../scripts/replay/generate.py 12374675390071826482 rebuilt
cmp manifest.json rebuilt/manifest.json
```

A silent comparison means all file hashes match. If you see a difference, check the XML serialization and the version of lxml before comparing validator results.
