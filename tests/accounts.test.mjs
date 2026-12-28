import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { temporary } from './environment.mjs';
import { AccountBook } from '../server/accounts.mjs';

const company = { name: 'Team Member', email: 'team@example.test' };
const personal = { label: '个人 GitHub', name: '私人 用户', email: '123+solo@users.noreply.github.com' };

test('profiles only store identity fields and survive editing and removal without a repository', async (t) => {
  const dir = await temporary(t, 'accounts');
  const book = new AccountBook(dir);
  assert.deepEqual(await book.list(), []);
  const [row] = await book.update({ op: 'save', ...personal, token: 'do-not-save', path: '/untrusted' });
  assert.deepEqual(row, { id: row.id, ...personal });
  assert.deepEqual(await new AccountBook(dir).list(), [row]);
  assert.doesNotMatch(await readFile(book.file, 'utf8'), /token|do-not-save|untrusted/);
  await assert.rejects(book.update({ op: 'save', ...company, label: personal.label }), /名称已存在/);
  await assert.rejects(book.update({ op: 'save', ...personal, label: '另一个' }), /已保存/);
  for (const invalid of [{ email: 'broken' }, { name: 'a\nb' }, { label: ' ' }, { name: '<bad>' }]) {
    await assert.rejects(book.update({ op: 'save', ...company, label: '公司', ...invalid }));
  }
  const next = await book.update({ op: 'save', accountId: row.id, ...company, label: '公司' });
  assert.deepEqual(next, [{ id: row.id, label: '公司', ...company }]);
  assert.deepEqual(await book.update({ op: 'remove', accountId: row.id }), []);
  await assert.rejects(book.update({ op: 'remove', accountId: row.id }), /变化/);
  await writeFile(book.file, 'malformed');
  await assert.rejects(book.update({ op: 'save', ...personal }), /已保留/);
  assert.equal(await readFile(book.file, 'utf8'), 'malformed');
});

test('manual project choice, global fallback, stale guards and real commits stay isolated', async (t) => {
  const dir = await temporary(t, 'identity');
  const global = join(dir, 'global.gitconfig');
  const original = '[user]\n\tname = Team Member\n\temail = team@example.test\n';
  await writeFile(global, original);
  // Configure the test environment before git.mjs captures its immutable environment.
  process.env.GIT_CONFIG_GLOBAL = global;
  const { createDispatcher } = await import('../server/dispatcher.mjs');
  const { git } = await import('../server/git.mjs');
  const home = join(dir, 'profile');
  await mkdir(home);
  await writeFile(join(home, 'projects.json'), JSON.stringify({
    initialized: true, projects: [], active: '', progress: [], settings: {},
  }));
  const dispatch = createDispatcher({ dir: home });
  const init = async (name) => {
    const path = join(dir, name);
    const { active: id } = await dispatch('open', { type: 'init', path });
    const config = join(path, '.git', 'config');
    return { id, path, config, before: await readFile(config, 'utf8') };
  };
  const team = await init('team');
  const solo = await init('个人 项目');
  const status = (p) => dispatch('status', { id: p.id });
  const apply = async (p, data, stamp) => dispatch('action', {
    id: p.id, action: 'identity', data, stamp: stamp ?? (await status(p)).stamp,
  });
  assert.deepEqual(await dispatch('accounts'), []);
  const [item] = await dispatch('account', { op: 'save', ...personal });
  await dispatch('account', { op: 'save', label: '公司', ...company });
  const choice = { accountId: item.id, name: item.name, email: item.email };
  assert.equal((await createDispatcher({ dir: home })('accounts')).length, 2);
  assert.equal(await readFile(solo.config, 'utf8'), solo.before);
  assert.equal((await status(solo)).identity.scope, 'global');
  await assert.rejects(apply(team, choice), /项目已切换/);
  await assert.rejects(apply(solo, { ...choice, name: 'other' }), /账号已变化/);
  const lock = solo.config + '.lock';
  await writeFile(lock, 'other git process');
  await assert.rejects(apply(solo, choice), /占用/);
  assert.equal(await readFile(lock, 'utf8'), 'other git process');
  await unlink(lock);
  assert.equal(await readFile(solo.config, 'utf8'), solo.before);
  const stale = (await status(solo)).stamp;
  const { state } = await apply(solo, choice);
  assert.equal(state.identity.scope, 'local');
  assert.deepEqual(state.identity.inherited, company);
  assert.deepEqual(state.identity.author, { name: item.name, email: item.email });
  assert.deepEqual((await status(team)).identity.author, company);
  await assert.rejects(apply(solo, { inherit: true }, stale), /已变化/);
  await assert.rejects(dispatch('action', { id: solo.id, action: 'commit', stamp: stale, data: { message: 'stale' } }), /已变化/);
  for (const [project, identity] of [[solo, personal], [team, company]]) {
    await dispatch('select', { id: project.id });
    await writeFile(join(project.path, 'file.txt'), 'test');
    await git(project.path, ['add', 'file.txt']);
    await dispatch('action', { id: project.id, action: 'commit', stamp: (await status(project)).stamp, data: { message: 'test' } });
    const author = await git(project.path, ['log', '-1', '--format=%an <%ae>|%cn <%ce>']);
    const expected = identity.name + ' <' + identity.email + '>';
    assert.equal(author.trim(), expected + '|' + expected);
  }
  await dispatch('select', { id: solo.id });
  await dispatch('account', { op: 'save', accountId: item.id, ...personal, name: 'new' });
  await assert.rejects(apply(solo, choice), /账号已变化/);
  await dispatch('account', { op: 'remove', accountId: item.id });
  assert.equal((await status(solo)).identity.name, personal.name);
  assert.deepEqual((await apply(solo, { inherit: true })).state.identity.author, company);
  assert.equal((await status(solo)).identity.local, false);
  await git(solo.path, ['config', '--local', 'user.email', personal.email]);
  assert.equal((await status(solo)).identity.scope, 'mixed');
  await apply(solo, { inherit: true });
  await git(solo.path, ['config', '--local', 'author.email', 'override@example.test']);
  assert.equal((await status(solo)).identity.author.email, 'override@example.test');
  await assert.rejects(apply(solo, personal), /额外配置/);
  assert.equal(await readFile(team.config, 'utf8'), team.before);
  assert.equal(await readFile(global, 'utf8'), original);
});
