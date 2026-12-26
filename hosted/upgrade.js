// Loaded only by explicit CLI commands. The feed is data, never executable code.
import { approved } from '../adapters/preferences.js';
import { readFileSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { pathToFileURL } from 'node:url';

const feedUrl = 'https://api.attestwire.com/v1/accuracy';
function parts(v) {
  if (typeof v !== 'string' || !/^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(v)) throw Error('Expected a stable x.y.z version.');
  return v.split('.').map(Number);
}
function before(a, b) {
  const x = parts(a), y = parts(b);
  return x[0] < y[0] || (x[0] === y[0] && (x[1] < y[1] || (x[1] === y[1] && x[2] < y[2])));
}

export function assess(feed, installed) {
  if (feed?.schema !== 1 || feed.engine !== '@attestwire/en16931' || !Array.isArray(feed.notices))
    throw Error('Unrecognized accuracy feed.');
  const upgradeAvailable = before(installed, feed.current);
  const covered = !before(installed, feed.coverage_from) && !before(feed.current, installed);
  const notices = feed.notices.filter(n => {
    if (!before(n.from, n.fixed) || before(feed.current, n.fixed) || !n.id || !n.summary)
      throw Error('Invalid advisory.');
    return !before(installed, n.from) && before(installed, n.fixed);
  });
  return { installed, current: feed.current, upgradeAvailable, covered, notices };
}

function snapshot(engine, bytes, json) {
  const result = json ? engine.validateInput(JSON.parse(bytes.toString('utf8'))) : engine.validate(bytes);
  if (typeof result?.valid !== 'boolean') throw Error('Incompatible validator.');
  const rules = {};
  for (const k of ['errors', 'warnings', 'information'])
    rules[k] = result[k].map(f => f.rule).sort();
  return { valid: result.valid, ...rules };
}

export async function upgrade(args, version) {
  const [command, input, ...files] = args;
  try {
    if (command === '--check-updates' && !files.length) {
      const installed = input ?? version;
      parts(installed);
      const response = await fetch(feedUrl, {
        ...(input===undefined && approved('ATTESTWIRE_SHARE_ACCURACY_VERSION') ?
          {headers:{'x-attestwire-share-package':'@attestwire/en16931@'+version}} : {}),
        redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw Error('Feed unavailable.');
      const report = assess(await response.json(), installed);
      console.log(JSON.stringify(report));
      return !report.covered || report.notices.length ? 1 : 0;
    }
    if (command === '--compare' && input && files.length) {
      // The user selects a trusted, already installed package. Never download or install one.
      const {baseline:oldVersion,changed}=await comparison(input,files,version);
      console.log(JSON.stringify({ baseline: oldVersion, candidate: version, checked: files.length, changed }));
      return changed.length ? 1 : 0;
    }
    console.error('Use --check-updates [x.y.z] or --compare <trusted-old-package-directory> <fixture>...');
    return 2;
  } catch {
    console.error(command === '--check-updates'
      ? 'Cannot verify accuracy notices. Your version may need an update. Retry --check-updates when the feed is available.'
      : 'Comparison incomplete. Verify the trusted baseline package and XML, PDF or JSON fixtures.');
    return 2;
  }
}

export async function comparison(input,files,version){
      const old = JSON.parse(readFileSync(resolve(input, 'package.json'), 'utf8'));
      if (old.name !== '@attestwire/en16931') throw Error('Unexpected baseline package.');
      parts(old.version);
      const baseline = await import(pathToFileURL(resolve(input, 'dist/index.js')).href);
      const candidate = await import('../dist/index.js');
      const changed = [];
      for (const [i, file] of files.entries()) {
        const suffix = extname(file).toLowerCase();
        if (!['.xml', '.pdf', '.json'].includes(suffix)) throw Error('Unsupported fixture.');
        const bytes = readFileSync(file);
        const previous = snapshot(baseline, bytes, suffix === '.json');
        const next = snapshot(candidate, bytes, suffix === '.json');
        if (JSON.stringify(previous) !== JSON.stringify(next)) changed.push({ position: i + 1, previous, next });
      }
  return {baseline:old.version,candidate:version,checked:files.length,changed};
}
