#!/usr/bin/env bash
# Independent reference run in a new directory. Keep reports for inspection.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
. "$here/../lib/validator-setup.sh"
require_java
root=$(mktemp -d)
echo "Reference files in $root"
cd "$root"
mkdir work
cd work
node "$here/run.mjs" --export panel
if [[ -n "${KOSIT_HOME:-}" && -n "${PEPPOL_HOME:-}" ]]; then
  jar=$(kosit_jar_path "$KOSIT_HOME")
  repo="$KOSIT_HOME/config"
  rules="$PEPPOL_HOME/xslt"
else
  ensure_kosit "$root/kosit"
  ensure_peppol "$root/peppol"
  jar=$(kosit_jar_path "$root/kosit")
  repo="$root/kosit/config"
  rules="$root/peppol/xslt"
fi
ln -s "$repo" "$root/official"
mkdir -p panel/{official,UBL_CEN,UBL_PEPPOL,CII_CEN,CII_PEPPOL}
# A mixed panel can exit nonzero. Require each report or a reference
# processing error, then compare all output with the original labels.
java -Xmx1g -jar "$jar" -s "$repo/scenarios.xml" -r "$repo/" -o "$PWD/panel/official" panel/XRechnung/*.xml >panel/kosit.log 2>&1 || grep 'Acceptable:' panel/kosit.log
for syntax in CII UBL; do
  for pass in CEN PEPPOL; do
    java -Xmx1g -cp "$jar" net.sf.saxon.Transform -s:"panel/$syntax" -xsl:"$rules/$pass-EN16931-$syntax.xsl" -o:"panel/${syntax}_$pass" >"panel/$syntax-$pass.log" 2>&1 || grep 'While processing' "panel/$syntax-$pass.log"
  done
done
python3 -B "$here/reference.py" panel
cmp panel/labels.json "$here/labels.json"
echo 'Reference labels matched.'
