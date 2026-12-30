"""Fetch pinned public invoice data, never execute code from the external projects."""
import json
import hashlib
import io
import subprocess
import tarfile
import tempfile
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
BENCH = 'ritoon/invoice-bench/tar.gz/79c6c6f52f0d4e40fcf2ecdf8b6ec7af35be959f'
KOSIT = 'itplr-kosit/xrechnung-testsuite/tar.gz/44c3905c69ca236aa3b94c04be1b7e9bd066ba03'
INDEX = '481b2063284a321d6e98656f4644c4df3dce0ff818e981dfa412909fbc56f415'

def fetch(repo, prefix, dest):
    archive = subprocess.check_output(['curl', '--max-time', '90', '--max-filesize', '20000000',
                                       '--retry', '2', '-fsS', 'https://codeload.github.com/' + repo])
    size = 0
    with tarfile.open(fileobj=io.BytesIO(archive), mode='r|gz') as files:
        for entry in files:
            rel = entry.name.partition('/')[2]
            if not entry.isfile() or not rel.startswith(prefix):
                continue
            name = rel[len(prefix):]
            if not (name.endswith('.xml') or name == 'cases.tsv'):
                continue
            path = (dest / name).resolve()
            size += entry.size
            if dest not in path.parents or path.exists() or size > 100000000:
                raise ValueError('Unexpected archive member')
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(files.extractfile(entry).read())

with tempfile.TemporaryDirectory() as tmp:
    folder = Path(tmp).resolve()
    fetch(BENCH, 'cases/', folder)
    index = (folder / 'cases.tsv').read_bytes()
    if hashlib.sha256(index).hexdigest() != INDEX:
        raise ValueError('Unexpected case index')
    fetch(KOSIT, 'src/test/', folder / 'external/xrechnung-testsuite/src/test')
    print('Attestwire', json.loads((BASE/'package.json').read_text())['version'],
          '· Invoice Bench · 561 indexed files · 2 excluded', flush=True)
    subprocess.run(['node', str(BASE / 'scripts/check-invoice-bench.mjs'), str(folder)], check=True)
