import { icon } from './icons.js';
export { icon };
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
export const base = (path) => path.split('/').pop();
export const dir = (path) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const short = (hash) => hash?.slice(0, 7) || '';
export const time = (date) =>
  date
    ? new Date(date).toLocaleString('zh-CN', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '';
export const btn = (act, txt = '', ico = '', tip = '', cls = '', attr = '') =>
  `<button type="button" data-act="${act}" class="${cls}${!txt ? ' ib' : ''}" ${tip ? `title="${esc(tip)}" aria-label="${esc(tip)}"` : ''} ${attr}>${ico ? icon(ico) : ''}${txt}</button>`;
export const ib = (act, ico, tip, cls = '', attr = '') => btn(act, '', ico, tip, cls, attr);
export const entry = (act, text, ico, sub = '', cls = '', attr = '') =>
  btn(
    act,
    `<span class="ell">${esc(text)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}`,
    ico,
    '',
    'menu-item ' + cls,
    attr
  );
export const empty = (ico, title, desc = '', actions = '') =>
  `<div class="empty">${icon(ico, 32)}<b>${esc(title)}</b>${desc ? `<p>${esc(desc)}</p>` : ''}${actions ? `<div class="row">${actions}</div>` : ''}</div>`;
export const loading = (msg = '加载中…') =>
  `<div class="empty"><span class="spin">${icon('loader-circle', 22)}</span>${msg}</div>`;
export const help = (lesson) => ib('learn', 'circle-help', '查看相关教程', 'muted', `data-lesson="${lesson}"`);
export const field = (name, label, placeholder = '', value = '', attr = 'required') =>
  `<label class="field">${esc(label)}<input type="text" name="${name}" placeholder="${esc(placeholder)}" value="${esc(value)}" autocomplete="off" spellcheck="false" ${attr}></label>`;
export const check = (name, label, on = false) =>
  `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}>${esc(label)}</label>`;
export const select = (name, label, opts, value) =>
  `<label class="field">${esc(label)}<select name="${name}">${opts.map((o) => `<option value="${esc(o[0])}" ${o[0] === value ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>`;
export const note = (text, warn = false) =>
  `<div class="note ${warn ? 'warn' : ''}">${icon(warn ? 'triangle-alert' : 'info')}<div>${esc(text)}</div></div>`;
const appearances = [
  ['light', '浅色', 'sun'],
  ['dark', '深色', 'moon'],
  ['system', '跟随系统', 'appearance-system'],
];
export function appearanceButton(value) {
  const [, label, glyph] = appearances.find(([mode]) => mode === value) || appearances[2];
  return ib('appearance', glyph, '外观模式 · ' + label, 'appearance-toggle', 'aria-haspopup="true"');
}
export function appearanceMenu(el, current = 'system') {
  menu(el, '<div class="menu-label">外观模式</div>' +
    appearances.map(([mode, label, glyph]) => entry('set-appearance', label, glyph,
      mode === current ? '✓' : '', mode === current ? 'chosen' : '', `data-theme-mode="${mode}"`)).join(''), true);
}
export function appearanceSettings(current = 'system') {
  return `<fieldset class="appearance-options"><legend>外观模式</legend>
    <div>${appearances.map(([mode, label, glyph]) =>
      `<label><input type="radio" name="theme" value="${mode}" ${mode === current ? 'checked' : ''}>
        <span>${icon(glyph, 17)}${label}${icon('check', 14)}</span></label>`).join('')}</div></fieldset>`;
}
export const labels = {
  U: '有冲突',
  M: '已修改',
  A: '新增',
  D: '已删除',
  R: '已重命名',
  T: '类型变更',
  C: '已复制',
};
export const badge = (code) => `<span title="${labels[code] || code}" class="badge b-${code}">${code}</span>`;
export const language = (path) =>
  ({
    tsx: 'TypeScript JSX',
    jsx: 'JavaScript JSX',
    ts: 'TypeScript',
    js: 'JavaScript',
    py: 'Python',
    css: 'CSS',
    md: 'Markdown',
    json: 'JSON',
    mjs: 'JavaScript',
    go: 'Go',
    rs: 'Rust',
    vue: 'Vue',
    yml: 'YAML',
    java: 'Java',
    html: 'HTML',
    sql: 'SQL',
    kt: 'Kotlin',
    sh: 'Shell',
    cpp: 'C++',
    c: 'C',
    cs: 'C#',
  })[base(path).split('.').pop().toLowerCase()] || '文本';

export function fileIcon(path) {
  const ext = base(path).split('.').pop().toLowerCase();
  const glyphs = {
    ts: ['#3178c6', 'TS'],
    js: ['#f3d134', 'JS'],
    mjs: ['#f3d134', 'JS'],
    json: ['#da9714', '{ }'],
    css: ['#8553d1', '#'],
    scss: ['#c45896', 'S'],
    py: ['#3979ad', 'Py'],
    md: ['#59749f', 'M↓'],
    html: ['#e06a41', '<>'],
    vue: ['#16a477', 'V'],
    java: ['#e46734', 'J'],
    rs: ['#9c6548', 'Rs'],
    go: ['#00a4c5', 'Go'],
  };
  if (['tsx', 'jsx'].includes(ext))
    return `<svg class="fileicon" viewBox="-12 -12 24 24" fill="none" stroke="#10addb" stroke-width="1.4"><circle r="2.2" fill="#10addb" stroke="none"/><ellipse rx="11" ry="4.2"/><ellipse rx="11" ry="4.2" transform="rotate(60)"/><ellipse rx="11" ry="4.2" transform="rotate(-60)"/></svg>`;
  const [color, sign] = Object.hasOwn(glyphs, ext) ? glyphs[ext] : [];
  if (!sign) return `<span class="fileicon muted">${icon('file-text', 16)}</span>`;
  const square = ['ts', 'js', 'mjs', 'md', 'py', 'scss'].includes(ext);
  return `<span class="fileicon"><span style="${square ? 'background:' + color + ';color:' + (color === '#f3d134' ? '#322f1d' : '#fff') : 'color:' + color + ';font-size:14px'}" class="glyph ext-${ext}">${esc(sign)}</span></span>`;
}

export async function api(name, data = {}, signal) {
  if (window.gitLeafDesktop) return window.gitLeafDesktop.invoke(name, data, signal);
  throw Error('无法访问桌面组件，请使用 GitLeaf 应用打开工作台。');
}

let toastTimer;
export function toast(message, error = false) {
  clearTimeout(toastTimer);
  const el = $('#toast');
  el.className = error ? 'bad' : '';
  el.innerHTML =
    icon(error ? 'circle-alert' : 'circle-check', 18) +
    `<span>${esc(message)}</span>` +
    ib('hide-toast', 'x', '关闭');
  el.hidden = false;
  toastTimer = setTimeout(() => (el.hidden = true), error ? 8000 : 3000);
}
export function friendly(e) {
  const error = e.message || String(e);
  if (/Author identity unknown|auto-detect email/.test(error))
    return '请点击右上角的提交账号，选择或新建账号并应用到当前仓库，然后重新提交。';
  if (/Authentication failed|could not read Username|Permission denied/.test(error))
    return '远端认证失败，请检查系统 Git 的登录凭据或 SSH 密钥。\n' + error;
  return error;
}
export const dlg = $('#dialog');
export function closeMenu() {
  $('#menu').hidden = true;
}
export function menu(el, html, right = false) {
  const m = $('#menu'),
    r = el.getBoundingClientRect();
  if (!m.hidden && m.source === el) {
    closeMenu();
    return;
  }
  m.source = el;
  m.innerHTML = html;
  m.hidden = false;
  m.style.left =
    Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, right ? r.right - m.offsetWidth : r.left)) + 'px';
  m.style.top =
    (r.bottom + m.offsetHeight + 12 < innerHeight ? r.bottom + 6 : Math.max(6, r.top - 6 - m.offsetHeight)) + 'px';
}
export function modal(
  title,
  body,
  { size = '', submit = '', danger = false, onSubmit, footer = '', focus = true } = {}
) {
  closeMenu();
  dlg.className = size;
  dlg.innerHTML = `<div class="dlg-head"><h2 id="dlg-title">${esc(title)}</h2>${ib('close', 'x', '关闭')}</div><form id="dlg-form">
    <div class="dlg-body">${body}</div>
    <div id="dlg-error" role="alert" hidden></div>
    ${submit || footer ? `<div class="dlg-foot">${footer}<i class="grow"></i>${btn('close', '取消', '', '', 'border')}${submit ? `<button type="submit" class="${danger ? 'danger' : 'primary'}">${esc(submit)}</button>` : ''}</div>` : ''}</form>`;
  if (!dlg.open) dlg.showModal();
  const form = $('#dlg-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!onSubmit || form.classList.contains('waiting')) return;
    form.classList.add('waiting');
    $('#dlg-error').hidden = true;
    try {
      const result = await onSubmit(Object.fromEntries(new FormData(form)), form);
      if (result !== false && form.isConnected) dlg.close();
    } catch (error) {
      showError(error);
    } finally {
      form.classList.remove('waiting');
    }
  };
  if (focus) $('input:not([type=checkbox]),textarea', form)?.focus();
}
export function showError(e) {
  if (e.name === 'AbortError') return;
  if (dlg.open) {
    const area = $('#dlg-error');
    area.textContent = friendly(e);
    area.hidden = false;
  } else toast(friendly(e), true);
}
export function confirmAction(title, body, submit, onSubmit, danger = false, footer = '') {
  modal(title, body, { submit, onSubmit, danger, footer });
}
export async function copy(text) {
  if (window.gitLeafDesktop && location.protocol === 'gitleaf:') {
    await api('copy', { text });
  } else {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const previous = document.activeElement;
      const input = document.createElement('textarea');
      input.value = text;
      input.style.cssText = 'position:fixed;left:-10000px;top:0';
      (dlg.open ? dlg : document.body).append(input);
      try {
        input.select();
        if (!document.execCommand('copy')) throw Error('未能写入剪贴板，请手动复制。');
      } finally {
        input.remove();
        previous?.focus({ preventScroll: true });
      }
    }
  }
  toast('已复制到剪贴板');
}
