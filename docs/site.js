'use strict';
const $ = (s) => document.querySelector(s);
const translated = [...document.querySelectorAll('[data-en]')];
for (const item of translated) item.dataset.zh = item.textContent;
let en = !navigator.language.toLowerCase().startsWith('zh');
let index = 0;
let furthest = 0;
let shot = 'diff';

// A self-contained excerpt from the practice project. No local files or Git API are used.
const samples = [
  {
    file: 'Dashboard.tsx',
    jump: 'useStats',
    hint: ['点 useStats，跟到函数定义', 'Click useStats to find its definition'],
    lines: [
      [9, '', 'export function Dashboard() {'],
      [10, '', '  const [period, setPeriod] ='],
      [10, '-', "    useState<Period>('week')"],
      [11, '+', "    useState<Period>('month')"],
      [11, '-', '  const [stats, setStats] = useState([])'],
      [12, '+', '  const { stats, loading } = useStats(period)'],
      [13, '', ''],
      [14, '+', '  if (loading) {'],
    ],
  },
  {
    file: 'useStats.ts',
    jump: 'getStats',
    hint: ['再点 getStats，查看请求实现', 'Click getStats to see the request'],
    lines: [
      [4, '›', 'export function useStats(period: string) {'],
      [5, '', '  const [stats, setStats] = useState([])'],
      [6, '+', '  const [loading, setLoading] = useState(true)'],
      [7, '', ''],
      [8, '', '  useEffect(() => {'],
      [9, '+', '    setLoading(true)'],
      [10, '+', '    getStats(period)'],
      [11, '+', '      .then(setStats)'],
    ],
  },
  {
    file: 'stats.ts',
    hint: ['已找到请求，点左上角的 ← 返回', 'Found it! Use ← above to go back.'],
    lines: [
      [1, '›', 'export function getStats(period: string) {'],
      [2, '', "  return fetch('/api/stats?period=' + period)"],
      [3, '', '    .then(response => response.json())'],
      [4, '', '}'],
    ],
  },
];
const captions = {
  diff: [
    '对照新旧代码，按文件或按块暂存要提交的内容。',
    'Review changes side by side. Stage one hunk or a whole file.',
  ],
  code: [
    '浏览整个项目，用函数大纲、定义跳转和回退理清调用关系。',
    'Browse every file. Follow definitions and return to your previous line.',
  ],
  lesson: [
    '10 节互动课。提交、推送和回退都能在本机练习。',
    'Ten hands-on lessons in Chinese. Commit, push and undo inside a local practice repository.',
  ],
};
function showDemo() {
  const sample = samples[index];
  $('#file').textContent = sample.file;
  $('#back').disabled = !index;
  $('#forward').disabled = index === furthest;
  $('#hint').textContent = sample.hint[Number(en)];
  $('#step').textContent = index + 1 + ' / 3';
  $('#count').replaceChildren();
  const count = (type) => sample.lines.filter(([, mark]) => mark === type).length;
  if (count('+')) {
    const minus = document.createElement('span');
    if (count('-')) minus.textContent = ' −' + count('-');
    $('#count').append('+' + count('+'), minus);
  }
  const lines = document.createElement('div');
  lines.className = 'lines';
  for (const [number, mark, source] of sample.lines) {
    const line = document.createElement('div');
    line.className = 'line ' + ({ '+': 'add', '-': 'del', '›': 'hit' }[mark] || '');
    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = number;
    const sign = document.createElement('span');
    sign.className = 'mark';
    sign.textContent = mark;
    const code = document.createElement('code');
    const parts = source.split(/('[^']*'|\b(?:export|function|const|if|return|useStats|getStats)\b)/g);
    for (const part of parts) {
      if (part === sample.jump) {
        const jump = document.createElement('button');
        jump.className = 'jump';
        jump.textContent = part;
        jump.onclick = () => {
          furthest = Math.max(furthest, ++index);
          showDemo();
          ($('.jump') || $('#back')).focus({ preventScroll: true });
        };
        code.append(jump);
      } else if (/^(export|function|if|return|const)$/.test(part) || part.startsWith("'")) {
        const token = document.createElement('span');
        token.className = part.startsWith("'") ? 'string' : 'keyword';
        token.textContent = part;
        code.append(token);
      } else code.append(part);
    }
    line.append(num, sign, code);
    lines.append(line);
  }
  $('#code').replaceChildren(lines);
  $('#code').scrollLeft = 0;
}
function showShot() {
  const text = captions[shot][Number(en)];
  $('#screen').src = $('#full').href = 'images/' + shot + '.png';
  $('#screen').alt = $('#caption').textContent = text;
  for (const button of document.querySelectorAll('[data-shot]'))
    button.setAttribute('aria-pressed', String(shot === button.dataset.shot));
}
function render() {
  document.documentElement.lang = en ? 'en' : 'zh-CN';
  document.title = 'GitLeaf · ' + (en ? 'Local Git GUI for Windows and Mac' : '轻量 Git 客户端');
  for (const item of translated) item.textContent = en ? item.dataset.en : item.dataset.zh;
  $('#lang').textContent = en ? '中文' : 'EN';
  $('#guide').href = 'https://github.com/GoJerry/GitLeaf/blob/main/docs/guide.' + (en ? 'en' : 'zh-CN') + '.md';
  showDemo();
  showShot();
}
$('#lang').onclick = () => {
  en = !en;
  render();
};
$('#back').onclick = () => {
  if (index) index--;
  showDemo();
};
$('#forward').onclick = () => {
  if (index < furthest) index++;
  showDemo();
};
$('#restart').onclick = () => {
  index = furthest = 0;
  showDemo();
};
for (const button of document.querySelectorAll('[data-shot]')) {
  button.onclick = () => {
    shot = button.dataset.shot;
    showShot();
  };
}
render();
