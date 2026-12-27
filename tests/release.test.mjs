import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (file) => readFile(new URL('../' + file, import.meta.url), 'utf8');
const tag = 'v' + JSON.parse(await read('package.json')).version;
const base = 'https://github.com/GoJerry/GitLeaf/releases/';
const downloads = [
  'GitLeaf-Windows-x64.zip',
  'GitLeaf-macOS-arm64.zip',
  'GitLeaf-macOS-x64.zip',
  'GitLeaf.exe',
  'GitLeaf-macOS-universal.zip',
  'SHA256SUMS.txt',
].map((name) => base + 'download/' + tag + '/' + name);

test('both READMEs, release notes and static website point to the complete desktop release', async () => {
  for (const file of ['README.md', 'README.zh-CN.md', 'docs/index.html', 'docs/release.md']) {
    const source = await read(file);
    const links = source.match(/https:\/\/github\.com\/GoJerry\/GitLeaf\/releases\/[^\s")<>]+/g) || [];
    const expected = new Set(downloads);
    if (file !== 'docs/release.md') expected.add(base + 'tag/' + tag);
    assert.deepEqual(new Set(links), expected, file);
    assert.ok(source.includes('GitLeaf ' + tag) || source.includes('> ' + tag + ' <'), file);
    if (file === 'docs/index.html') assert.ok(source.includes('DOWNLOAD <span>/</span> ' + tag.toUpperCase()));
  }
});
