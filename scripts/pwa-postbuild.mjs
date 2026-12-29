// After `expo export --platform web`: list every built file for the service worker to
// pre-cache, and stamp sw.js with a build version so installed apps pick up new deploys.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Another folder can be given to check a build outside dist. */
const dist = process.argv[2] ?? 'dist';
const skip = new Set(['sw.js', 'precache.json', 'metadata.json']);

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files = walk(dist)
  .map((p) => '/' + relative(dist, p).split('\\').join('/'))
  .filter((p) => !skip.has(p.slice(1)) && !p.endsWith('.map'))
  .map((p) => (p === '/index.html' ? '/' : p))
  .sort();

const hash = createHash('sha256');
for (const f of files) hash.update(f === '/' ? readFileSync(join(dist, 'index.html')) : f);
const version = `pulse-${hash.digest('hex').slice(0, 10)}`;

writeFileSync(join(dist, 'precache.json'), JSON.stringify({ version, files }, null, 2));
const swPath = join(dist, 'sw.js');
writeFileSync(swPath, readFileSync(swPath, 'utf8').replace("'pulse-dev'", `'${version}'`));
console.log(`PWA: ${files.length} files pre-cached as ${version}`);
