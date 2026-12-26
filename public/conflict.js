import { $, esc, btn, modal, note, icon } from './ui.js';
import { A, S, request } from './state.js';

function firstBlock(text) {
  const pattern =
    /^<{7,}(?: .*)?\n([\s\S]*?)^(?:\|{7,}(?: .*)?\n[\s\S]*?^)?={7,}\n([\s\S]*?)^>{7,}(?: .*)?(?:\n|$)/m;
  const match = pattern.exec(text);
  if (!match) return;
  return { start: match.index, end: match.index + match[0].length, ours: match[1], theirs: match[2] };
}
export async function editConflict(path) {
  const { content, token } = await request('conflict-file', { path });
  const rebase = S.status.operation === 'rebase';
  const choices = [
    [rebase ? '变基目标' : '当前一侧', 'ours'],
    [rebase ? '正在重放的提交' : '合入一侧', 'theirs'],
    ['同时保留', 'both'],
  ];
  modal(
    '逐段解决冲突',
    `<b class="ell" title="${esc(path)}">${esc(path)}</b><div id="conflict-options"></div>
    <label class="field">合并结果，可直接编辑<textarea id="merged" class="mono" spellcheck="false" rows="10"></textarea></label>
    <small class="muted">确认内容后再保存。文件将写回工作区并暂存，尚未提交。</small>`,
    {
      size: 'merge-editor',
      submit: '保存并暂存',
      focus: false,
      footer: btn('restore-text', '重新选择', 'rotate-ccw', '', 'border'),
      onSubmit: () => A.run('resolve-text', { path, token, content: $('#merged').value }),
    }
  );
  const box = $('#merged'),
    area = $('#conflict-options');
  function update() {
    const block = firstBlock(box.value);
    const submit = $('#dlg-form [type=submit]');
    submit.disabled = !!block;
    if (!block) {
      area.innerHTML = note('没有待选择的冲突段。请核对合并结果，或继续手动编辑。');
      return;
    }
    const remaining = (box.value.match(/^<{7,}(?: .*)?$/gm) || []).length;
    area.innerHTML = `<div class="row"><span class="muted">还有 ${remaining} 处冲突</span><i class="grow"></i>${btn('take', '同时保留', 'plus', '', 'border', 'data-side="both"')}</div>
      <div class="compare-conflict">${choices
        .slice(0, 2)
        .map(
          ([name, side]) =>
            `<section><div class="row"><b>${name}</b><i class="grow"></i>${btn('take', '采用此段', 'check', '', 'link', `data-side="${side}"`)}</div><pre>${esc(block[side] || '（空）')}</pre></section>`
        )
        .join('')}</div>`;
    area.onclick = (e) => {
      const side = e.target.closest('button')?.dataset.side;
      if (!side) return;
      const next = side === 'both' ? block.ours + block.theirs : block[side];
      box.setRangeText(next, block.start, block.end, 'select');
      box.focus();
      update();
    };
  }
  function reset() {
    box.value = content;
    update();
  }
  $('#dlg-form [data-act=restore-text]').onclick = reset;
  box.oninput = update;
  reset();
}
