# Reproduce the Attestwire 1.21.0 comparison

Check whether you get the [same results](https://attestwire.com/accuracy) before relying on a validator. You can replay every case for free. Use Git, Node.js 22 and npm from a terminal. No account, API key or customer invoice is needed.

```sh
git clone --depth 1 --branch v1.21.0 https://github.com/attestwire/en16931.git
cd en16931
npm ci
npm run build
node scripts/replay/run.mjs
```

The script downloads 20 [public KoSIT examples](https://github.com/itplr-kosit/xrechnung-testsuite/tree/44c3905c69ca236aa3b94c04be1b7e9bd066ba03/src/test/business-cases/standard). It reconstructs 622 XML files in memory, verifies every file hash and runs both modes against the locked reference decisions. It reads no customer files and sends no invoices. A successful run prints “Every replayed outcome matched the published record.” This confirms reproducibility on these cases. It cannot predict whether your buyer will accept a file.

## Compare all six builds

From the same directory, install the optional benchmark dependencies and run the comparison. This can take several minutes.

```sh
npm ci --prefix scripts/replay --ignore-scripts
node scripts/replay/run.mjs --all
```

This adds Attestwire 1.20.0 and four other libraries. The output shows matching decisions, missed rejections, additional rejections, exceptions and excluded cases. An exception is a failed call and earns no agreement. An excluded case has no usable reference verdict. If a result differs, the command exits with an error and identifies the file and method. Method numbers start at zero in [the evidence file](../blind/1.21.0.json). See [scoring and settings](PROTOCOL.md).

## Verify the reference decisions independently

Install Java 17, Python 3 with lxml, Bash, curl, unzip and tar. Run the following from the same checkout.

```sh
bash scripts/replay/reference.sh
```

This downloads the pinned validators and rules, writes synthetic inputs and reports in a new temporary directory and compares all reference labels. A match prints “Reference labels matched.” The first line gives you the directory to inspect. If you already have the artifacts, set KOSIT_HOME to the folder with the standalone JAR and config directory and PEPPOL_HOME to the folder with the compiled xslt directory. Use absolute paths.

## Inspect a disagreement

Run `node scripts/replay/run.mjs --export examples-121` to write the XML into a new directory. Search [labels.json](labels.json) for the file name to see the source, edit, reference stage and codes. The same row number in the evidence file contains each library’s outcome. [The key](../reference-check.md) explains the letters.

[generate.py](generate.py) contains the original edits. Run it from an empty directory with Python 3 and lxml and the [pinned KoSIT archive](https://github.com/itplr-kosit/xrechnung-testsuite/archive/44c3905c69ca236aa3b94c04be1b7e9bd066ba03.tar.gz) saved as `../kosit.tar.gz`. Compare the resulting blind/manifest.json with the [locked manifest](manifest.json). The Node replay applies equivalent byte edits from changes.json to avoid differences between XML serializers. The examples are modified from the [Apache-2.0 licensed test suite](https://github.com/itplr-kosit/xrechnung-testsuite/blob/44c3905c69ca236aa3b94c04be1b7e9bd066ba03/LICENSE).
