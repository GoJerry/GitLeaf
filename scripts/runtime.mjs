// Package the exact Node binary used to test this build, together with its notices.
import { chmod, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';

const [binary, notices] = process.argv.slice(2);
if (!binary || !notices || !isAbsolute(binary) || !isAbsolute(notices) || binary === notices)
  throw Error('Expected absolute destinations for the Node executable and its license.');
if (Number(process.versions.node.split('.')[0]) < 22) throw Error('Node.js 22 or newer required.');
const prefix = process.platform === 'win32' ? dirname(process.execPath) : resolve(dirname(process.execPath), '..');
let license = await readFile(join(prefix, 'LICENSE'), 'utf8').catch(() => '');
const valid = (s) => /Node\.js (is |itself )?licensed|Node\.js contributors/i.test(s) && s.includes('OpenSSL');
if (!valid(license)) {
  // Some tool caches only contain the executable. Get notices from the matching upstream tag.
  const url = 'https://raw.githubusercontent.com/nodejs/node/' + process.version + '/LICENSE';
  const response = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'error' });
  if (!response.ok) throw Error('Node.js license unavailable for ' + process.version);
  license = await response.text();
}
if (!valid(license)) throw Error('Incomplete Node.js notices. Aborting distribution build.');
for (const file of [binary, notices]) await mkdir(dirname(file), { recursive: true });
await writeFile(notices, license);
await copyFile(process.execPath, binary);
if (process.platform !== 'win32') await chmod(binary, 0o755);
console.log('Bundled Node.js', process.version, process.platform, process.arch);
