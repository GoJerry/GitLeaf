import { primaryKey, altKey } from './keys.js';
const lessons = [
  {
    id: 'changes',
    name: '看懂变更',
    title: '这次改了什么？',
    intro: 'Git 用仓库保存项目的版本记录。你正在编辑的文件组成工作区，每次提交都会保存一个版本。',
    steps: [
      '在工作区左边选一个文件。M 表示修改，A 表示新增，D 表示删除，R 表示重命名。',
      '在右边看前后两个版本。红色标出旧内容，绿色标出新内容，一行改写通常会同时出现两种颜色。',
    ],
    commands: [
      ['git status --short', '列出变更和暂存状态'],
      ['git diff HEAD', '比较上次提交和当前内容，未跟踪的新文件除外'],
    ],
    question: '同一行先标红，再出现一行绿色文字，可能发生了什么？',
    choices: [
      ['提交失败了', '颜色只表示内容差异。提交失败时会有单独的错误提示。'],
      ['改写了一行', '旧文字被移除，新文字被加入，合起来就是一次改写。'],
      ['文件已上传', '这里显示的是文件的两个版本。上传到远端需要推送。'],
    ],
    correct: 1,
    go: ['changes', '查看变更'],
  },
  {
    id: 'commit',
    name: '暂存与提交',
    title: '只提交这次想保存的改动',
    intro: '把准备一起保存的改动放进暂存区，这一步叫暂存。提交会把暂存区的内容记进本地历史。',
    flow: [
      ['工作区', '编辑文件'],
      ['暂存区', '勾选文件'],
      ['本地历史', '提交'],
    ],
    steps: [
      '在工作区勾选相关文件。取消勾选会撤销暂存，文件修改仍在。如果又改了同一文件，点「暂存剩余修改」把新改动也加进来。',
      '填写清楚的提交说明，例如“修复日期筛选失效”，再点「提交」。第一次提交可能需要设置姓名和邮箱。',
    ],
    commands: [
      ['git add -- <文件路径>', '暂存指定文件'],
      ['git commit -m "修复日期筛选失效"', '提交已暂存的内容'],
    ],
    question: '改了三个文件，只暂存了其中一个。点击「提交」会怎样？',
    choices: [
      ['三个一起提交', 'Git 只会提交暂存区的内容，另两个文件还没暂存。'],
      ['自动推送给团队', '提交只写入本地历史，之后还要推送才能与团队共享。'],
      ['只提交选中的文件', '另两个文件的改动会留在工作区，可以留到下次提交。'],
    ],
    correct: 2,
    go: ['changes', '去工作区'],
  },
  {
    id: 'history',
    name: '提交历史',
    title: '找到引入问题的那次提交',
    intro: '每次提交都有唯一的提交号，还会记录作者、时间和说明。HEAD 表示你当前所在的版本。',
    flow: [
      ['创建项目', '第一次提交'],
      ['添加图表', '上一个版本'],
      ['修改筛选', '当前版本 HEAD'],
    ],
    steps: [
      '打开「提交历史」，从说明中找出与问题相关的记录，选中它查看改动文件。',
      '点开一个文件，对照这次提交与上一个版本。记下提交号，告诉同事你看的是哪次改动。',
    ],
    commands: [
      ['git log --oneline', '逐行查看提交号和说明'],
      ['git show <提交号>', '查看一次提交的具体修改'],
    ],
    question: '只想查看昨天那次提交改了哪些行，应该怎么做？',
    choices: [
      ['在历史里查看差异', '查看历史不会改变当前文件，可以放心逐条比较。'],
      ['重置到昨天', '重置会移动当前分支，查看差异无需改变版本。'],
      ['重新克隆项目', '本地仓库已经保存了提交记录，先打开历史即可。'],
    ],
    correct: 0,
    go: ['history', '查看历史'],
  },
  {
    id: 'branch',
    name: '分支与合并',
    title: '开发新功能，保留原来的版本',
    intro: '分支让你沿着同一个起点独立开发。合并会把另一条分支的提交带入你当前所在的分支。',
    flow: [
      ['main', '从主分支出发'],
      ['feature/search', '开发并提交'],
      ['main', '切回并合并'],
    ],
    steps: [
      '在练习仓库先提交或储藏已有改动，切到 main，创建并切换到 feature/search，在新分支完成提交。',
      '切回 main，再合并 feature/search。真实项目的主分支可能受保护，请按团队要求发起合并请求。',
      '工作区里可以留着未暂存的新文件。只要合并不会覆盖它，文件会留在原处，也不会被加入合并提交。若提示路径冲突，请先把对应文件移到安全位置，再合并并比对内容。',
    ],
    commands: [
      ['git switch -c feature/search', '基于当前版本创建并切换分支'],
      ['git switch main', '切回接收改动的分支'],
      ['git merge feature/search', '合入新功能'],
    ],
    question: '想让 main 收到 feature/search 的修改，执行合并时应在哪个分支？',
    choices: [
      ['feature/search', '在功能分支上合并 main，更新的会是功能分支。'],
      ['main', '合并的目标是当前分支。先切到 main，再选功能分支作为来源。'],
      ['任意分支', '合并有方向。先确定哪个分支要接收改动。'],
    ],
    correct: 1,
    go: ['branches', '查看分支'],
  },
  {
    id: 'stash',
    name: '储藏工作',
    title: '临时切走，保留未完成的工作',
    intro: '接到紧急任务，手上的修改还不能提交时，可以先储藏。储藏会把改动单独保存在本机，稍后再拿回来。',
    flow: [
      ['储藏', '收好改动'],
      ['切换分支', '处理急事'],
      ['应用储藏', '接着工作'],
    ],
    steps: [
      '仓库已有提交且没有冲突时，打开「储藏」，写一句方便辨认的说明。默认包含新文件，忽略的文件除外。',
      '切回原分支后，先用“应用”恢复修改。它会保留储藏记录，确认文件正确后再删除记录。',
    ],
    commands: [
      ['git stash push -u -m "搜索框做到一半"', '储藏改动和未跟踪的文件'],
      ['git stash list', '查看储藏列表'],
      ['git stash apply', '应用最近一条，保留储藏记录'],
    ],
    question: '想恢复最近一条储藏，同时保留这份备份，应该选择什么？',
    choices: [
      ['删除储藏', '删除会移除记录。先恢复内容，再检查工作区。'],
      ['弹出储藏', '弹出成功后会移除这条记录。想保留记录时请选择应用。'],
      ['应用储藏', '应用会把修改放回工作区，记录仍保留在储藏列表中。'],
    ],
    correct: 2,
    go: ['stash', '查看储藏'],
  },
  {
    id: 'sync',
    name: '远程协作',
    title: '同步同事的提交，分享自己的修改',
    intro:
      '团队共用的仓库叫远端，常见名称是 origin。本地分支关联的远程分支叫上游。领先表示有待推送的提交，落后表示有待接收的提交。',
    flow: [
      ['获取远端 Fetch', '更新远端记录'],
      ['拉取 Pull', '更新本地分支'],
      ['推送 Push', '发布本地提交'],
    ],
    steps: [
      '选择「拉取」并核对远端和目标分支。只有远端有新提交时可以快进。只有本地有新提交时，核对后即可推送。',
      '如果两边都有新提交，选「合并」保留双方历史。团队要求线性历史且本地提交尚未共享时，也可以选「变基」。确认前检查分支、版本和双方提交数。',
      '点「推送」后先核对目标分支和「变更文件」。点击文件查看差异。「提交记录」里还可以检查后来又被改回去的内容。搜索和筛选只改变显示范围。',
      '普通推送只发送已提交的版本。「提交并推送」还会加入本次暂存的内容。只暂存了一部分时，其他修改仍留在本机。',
      '如果推送因远端进度被拒绝，点「获取并检查」。更新后解决可能出现的冲突，检查代码，再单独推送。',
    ],
    commands: [
      ['git fetch', '刷新远端记录，不合入当前分支'],
      ['git pull --ff-only', '可直接前移时才更新本地分支'],
      ['git merge @{upstream}', '获取后，合并当前分支跟踪的远程分支'],
      ['git push', '推送到已关联的上游分支'],
    ],
    question: '只想知道同事做了什么，暂时保留本地分支原样，用哪一步？',
    choices: [
      ['获取远端', '获取会刷新远端记录，方便先比较，再决定是否合入。'],
      ['拉取', '拉取会尝试把远程提交合入本地分支。'],
      ['推送', '推送是向远端发送自己的提交。先获取才能更新远端记录。'],
    ],
    correct: 0,
    go: ['sync', '查看同步选项'],
  },
  {
    id: 'conflict',
    name: '解决冲突',
    title: '两个版本都改了同一处',
    intro: 'Git 无法自动判断该保留哪种写法时，就会暂停操作，请你解决冲突。下面以合并冲突为例。',
    flow: [
      ['查看冲突', '对照双方内容'],
      ['解决冲突', '编辑并暂存'],
      ['继续合并', '完成这次操作'],
    ],
    steps: [
      '在「解决冲突」中选「逐段选择并编辑合并结果」。逐段采用某一侧或同时保留，整理最终内容后再保存并暂存。',
      '处理完全部冲突，测试后再继续。拿不准可先备份文件，再中止合并。变基时“我方”通常指上游，要先核对内容。',
    ],
    commands: [
      ['git status', '查看哪些文件还有冲突'],
      ['git add -- <文件路径>', '把编辑好的文件标为已解决'],
      ['git merge --continue', '全部解决后继续合并'],
    ],
    question: '两个人的修改都要保留时，应如何处理冲突？',
    choices: [
      ['直接保留我方', '这样可能丢掉同事的改动。逐处检查两边的内容更稳妥。'],
      ['手动整合后暂存', '整合双方改动、移除冲突标记，再暂存并检查最终结果。'],
      ['保留冲突标记', '标记只是 Git 留下的提示，应在暂存前移除。'],
    ],
    correct: 1,
    go: ['changes', '查看工作区'],
  },
  {
    id: 'undo',
    name: '安全回退',
    title: '选对撤销方式，尽量保留工作成果',
    intro: '先确认改动是否已提交、是否与团队共享。动手前先查看差异，提交或储藏需要保留的修改。',
    flow: [
      ['只想取消勾选', '撤销暂存'],
      ['本地提交要重做', '软重置 Soft'],
      ['共享提交有误', '撤销提交 Revert'],
    ],
    steps: [
      '取消勾选会撤销暂存。要重做还没分享的最新提交，可在历史里选上一个版本，点「回退到此版本」，用软重置保留修改。',
      '共享分支上优先用「撤销这次提交」新增一条抵消错误的提交。硬重置会改写工作区文件，请谨慎使用。',
    ],
    commands: [
      ['git restore --staged -- <文件路径>', '在已有提交的仓库中撤销暂存'],
      ['git reset --soft HEAD~1', '有上一版本且未分享时，退回一版并保留暂存'],
      ['git revert <提交号>', '生成一条抵消指定改动的新提交'],
    ],
    question: '同事已拉取了一个错误提交，如何修正并保留共享历史？',
    choices: [
      ['硬重置并强推', '这会重写团队共享历史，可能覆盖他人的成果。'],
      ['取消文件勾选', '取消勾选只影响暂存区，对已经提交的内容无效。'],
      ['撤销这次提交', 'Revert 会保留原提交，再推送新的修正提交，同事就能正常拉取。'],
    ],
    correct: 2,
    go: ['history', '查看历史'],
  },
  {
    id: 'import',
    name: '接入自己的项目',
    title: '导入、克隆和初始化怎么选？',
    intro: '准备好自己的项目后，从顶部项目选择器进入导入界面。先看电脑上是否已经有了项目文件。',
    flow: [
      ['本地已有仓库', '导入'],
      ['只有仓库地址', '克隆'],
      ['普通项目文件夹', '初始化'],
    ],
    steps: [
      '本地已有 Git 仓库，选择它的根目录。只有团队给的仓库地址时，把它克隆到一个新的目录。',
      '自己的项目还没用过 Git 时，选择初始化。首次提交前检查文件列表，用 .gitignore 排除密钥、密码和构建产物。',
    ],
    commands: [
      ['git status', '在现有仓库中检查状态'],
      ['git clone <仓库地址>', '从可信远端复制项目和历史'],
      ['git init', '在当前目录初始化仓库'],
    ],
    question: '同事发来一个项目仓库地址，本机还没有副本。该选择什么？',
    choices: [
      ['克隆', '克隆会把仓库和已有历史复制到本地，并记录远端地址。'],
      ['初始化', '初始化用于开始管理本地项目，不会下载团队仓库。'],
      ['导入本地仓库', '导入适合已经在电脑上的仓库。先克隆，才能获得项目文件。'],
    ],
    correct: 0,
    go: ['import', '导入项目'],
  },
  {
    id: 'browse',
    name: '阅读与跳转',
    title: '从函数调用找到它的定义',
    intro: '看到 useStats(period) 这行调用时，跳到函数定义就能读到它如何获取数据。',
    flow: [
      ['Dashboard.tsx', '找到页面调用'],
      ['useStats', '查看数据处理'],
      ['getStats', '找到接口请求'],
    ],
    steps: [
      `按 ${primaryKey}+P 输入 Dashboard.tsx:12，回车打开文件并定位到第 12 行。也可以在差异视图点「查看源码」。`,
      `按住 ${primaryKey}，依次单击 useStats 和它调用的 getStats。每个文件都有自己的标签。用 ${altKey}+← 回到调用处，${altKey}+→ 前进。`,
      `按 ${primaryKey}+Shift+F 搜索 getStats，按 F4 查看下一处。点「符号」只查找函数和类型。右键函数名可查找同名用法，结果也可能包含注释。`,
      `用 Ctrl+Tab 切换标签，${primaryKey}+W 关闭，${primaryKey}+Shift+T 重新打开。按 ${primaryKey}+F 查找当前文件中的文字。`,
    ],
    commands: [
      ['git ls-files -- src', '列出 src 目录下 Git 已跟踪的文件'],
      ['git grep -n -w useStats -- src', '查找 useStats 出现的位置和行号'],
    ],
    question: '从 useStats 跳到 getStats 的定义后，怎样回到刚才阅读的位置？',
    choices: [
      [`${primaryKey}+F`, '这会在当前文件里查找文字。返回调用处要用后退快捷键。'],
      [`${altKey}+←`, `这会回到上一次跳转前的位置。要再看 getStats，按 ${altKey}+→ 即可。`],
      [`${primaryKey}+G`, '这适合已知行号的情况。返回上一个文件时无需记住行号。'],
    ],
    correct: 1,
    go: ['browse', '打开全部文件'],
  },
  {
    id: 'accounts',
    name: '多账号配置',
    title: '在公司项目和个人 GitHub 之间切换',
    intro: '每次提交都会记录姓名与邮箱。推送时，远端还会通过系统 Git 凭据或 SSH 密钥核对访问权限。',
    flow: [
      ['保存账号', '只存到本机'],
      ['选择项目', '确认姓名与邮箱'],
      ['应用账号', '仅改这个仓库'],
    ],
    steps: [
      '点右上角人物图标。可把已有身份保存为账号，或点「新建账号」录入个人信息。',
      '切到个人项目，在账号列表点「使用」，核对仓库路径与邮箱后点「应用到此仓库」。提交框下方可以复查身份。',
      '回到公司项目，它会沿用原配置。想取消仓库覆盖时，在该项目点「恢复默认」并确认。',
    ],
    commands: [
      ['git config --show-scope --get user.name', '查看生效的姓名和配置范围'],
      ['git config --show-scope --get user.email', '查看生效的邮箱和配置范围'],
    ],
    question: '保存了个人账号，怎样让它只用于个人仓库？',
    choices: [
      ['修改全局邮箱', '所有继承默认邮箱的项目都会受到影响。'],
      ['在个人仓库确认应用', '仓库配置会保留，切换项目不会改写其他仓库。'],
      ['只添加到本机列表', '保存账号还不会修改任何仓库。'],
    ],
    correct: 1,
    go: ['accounts', '管理提交账号'],
  },
];

export const lessonCount = lessons.length;

function escapeText(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function diagram(lesson, icon) {
  if (!lesson.flow) {
    return `<div class="learn-diff" aria-label="同一行文字修改前后对照">
      <div><span>上次提交</span><code>− gap: 12px</code></div>
      <div><span>工作区</span><code>+ gap: 16px</code></div>
    </div>`;
  }
  return `<div class="learn-flow">${lesson.flow
    .map(([label, note]) => `<div><b>${label}</b><span>${note}</span></div>`)
    .join(icon('arrow-right', 14))}</div>`;
}

function context(status, id) {
  const { files = [], ahead = 0, behind = 0, upstream, operation } = status || {};
  const conflicts = files.filter((file) => file.conflict).length;
  if (id === 'commit') return `已暂存 ${files.filter((file) => file.staged).length} 个文件`;
  if (id === 'sync') return upstream ? `领先 ${ahead} · 落后 ${behind}` : '当前分支未关联上游';
  if (id === 'conflict') return conflicts ? `待解决 ${conflicts} 个冲突文件` : '当前没有冲突';
  if (id === 'changes' || id === 'stash')
    return files.length ? `当前有 ${files.length} 个文件变更` : '当前工作区没有变更';
  if (id === 'branch' && operation) return '请先完成进行中的操作';
  return '';
}

function exercise(status, id) {
  const { files = [], operation } = status || {};
  if (files.some((file) => file.conflict))
    return id === 'conflict' ? '逐个打开有冲突的文件，核对双方的改动，再决定如何合并。' : '';
  if (operation) return '';
  switch (id) {
    case 'changes':
      return files.some((file) => file.path === 'src/pages/dashboard.css')
        ? '打开 dashboard.css，找到上面的 gap 数值变化。除了间距，还改了什么？'
        : files.length
          ? '选一个文件，在右边找出本次增加或删除的内容。'
          : '';
    case 'commit':
      return files.length ? '核对勾选项，写一句说明并提交。再打开历史，找出刚才写的那句话。' : '';
    case 'history':
      return '找一条改了多个文件的提交，逐个查看差异，试着用一句话概括这次改动。';
    case 'branch':
      return '练习项目自带 feature/dashboard 分支。提交或储藏已有改动后，切到 main，尝试合入它。';
    case 'stash':
      return files.length ? '储藏当前改动，再应用刚才的记录，检查工作区的文件是否恢复。' : '';
    case 'sync':
      return '练习仓库最初的 origin 在本机。先核对远端地址，获取远端，看看本地分支领先多少。';
    case 'undo':
      return '在历史中选一次提交，打开「回退到此版本」，比较三种模式的说明，然后取消。';
    case 'browse':
      return `打开 src/pages/Dashboard.tsx，依次跳到 useStats 和 getStats，再按两次 ${altKey}+← 返回。`;
    default:
      return '';
  }
}

// Course navigation changes only the lesson. Practice and navigation open
// the matching view in the app, leaving all Git operations to the user.
export function mountLearn(container, { demo, practice, navigate, status, progress = [], mark, icon, lesson }) {
  const completed = new Set(lessons.filter((item) => progress.includes(item.id)).map((item) => item.id));
  const answers = new Map();
  const initial = lessons.findIndex((item) => item.id === lesson);
  let index =
    initial >= 0
      ? initial
      : Math.max(
          0,
          lessons.findIndex((item) => !completed.has(item.id))
        );
  const root = document.createElement('div');
  root.className = 'learn-root';
  root.innerHTML = `
    <aside class="learn-side">
      <div class="learn-progress">
        <span>${icon('book-open', 15)} 学习进度</span><b></b>
        <div class="learn-track" aria-hidden="true">${lessons.map(() => '<i></i>').join('')}</div>
      </div>
      <nav class="learn-list" aria-label="课程目录">
        ${lessons.map((item, i) => `<button type="button" data-lesson="${i}"><span></span>${item.name}</button>`).join('')}
      </nav>
      ${
        demo
          ? `<div class="learn-demo">${icon('circle-check', 15)} 正在使用练习仓库</div>`
          : `<button type="button" class="learn-practice" data-practice>${icon('play', 14)} 打开练习仓库</button>`
      }
    </aside>
    <div class="learn-main">
      <article class="learn-content"></article>
      <div class="learn-footer">
        <button type="button" data-prev>${icon('chevron-left', 14)} 上一课</button>
        <button type="button" data-next>下一课 ${icon('chevron-right', 14)}</button>
        <button type="button" class="learn-jump" data-go></button>
      </div>
    </div>`;
  container.replaceChildren(root);
  const list = root.querySelector('.learn-list');
  const content = root.querySelector('.learn-content');

  function updateProgress() {
    root.querySelector('.learn-progress b').textContent = `${completed.size} / ${lessonCount}`;
    root
      .querySelectorAll('.learn-track i')
      .forEach((part, i) => part.classList.toggle('learn-filled', i < completed.size));
    Array.from(list.children).forEach((button, i) => {
      const done = completed.has(lessons[i].id);
      button.classList.toggle('learn-done', done);
      button.setAttribute('aria-current', index === i ? 'step' : 'false');
      button.firstElementChild.innerHTML = done ? icon('check', 13) : i + 1;
      button.setAttribute('aria-label', `第 ${i + 1} 课，${lessons[i].name}${done ? '，已完成' : ''}`);
    });
  }

  function updateQuiz() {
    const { id, correct, choices } = lessons[index];
    const answer = answers.get(id);
    if (answer === undefined) return;
    const passed = answer === correct;
    const quiz = content.querySelector('.learn-quiz');
    quiz.querySelectorAll('button').forEach((button, i) => {
      button.setAttribute('aria-pressed', i === answer ? 'true' : 'false');
    });
    quiz.classList.toggle('learn-passed', passed);
    quiz.querySelector('[role="status"]').textContent =
      `${passed ? '答对了。' : '再想一想。'}${choices[answer][1]}`;
  }

  function show(next, focus = true) {
    if (next < 0 || next >= lessonCount) return;
    index = next;
    const item = lessons[index];
    content.innerHTML = `
      <div class="learn-meta"><span>第 ${index + 1} 课</span><span></span></div>
      <h3 tabindex="-1">${item.title}</h3>
      <p>${item.intro}</p>
      ${diagram(item, icon)}
      <ol>${item.steps.map((step) => `<li>${step}</li>`).join('')}</ol>
      <details class="learn-commands">
        <summary>${icon('terminal', 15)} 查看 Git 命令示例 ${icon('chevron-right', 14)}</summary>
        ${item.commands.map(([command, description]) => `<div><code>${escapeText(command)}</code><span>${description}</span></div>`).join('')}
      </details>
      <section class="learn-quiz">
        <h4>${icon('circle-help', 16)} ${item.question}</h4>
        <div>${item.choices.map(([label], i) => `<button type="button" data-choice="${i}" aria-pressed="false">${label}</button>`).join('')}</div>
        <p role="status"></p>
      </section>${demo ? '<p class="learn-task"></p>' : ''}`;
    if (demo) {
      const task = exercise(status, item.id);
      if (task)
        content.querySelector('.learn-task').innerHTML = `${icon('play', 13)} <b>动手试试</b><span>${task}</span>`;
    }
    content.querySelector('.learn-meta span:last-child').textContent = context(status, item.id);
    root.querySelector('[data-prev]').disabled = index === 0;
    root.querySelector('[data-next]').disabled = index === lessonCount - 1;
    root.querySelector('[data-go]').innerHTML = `${item.go[1]} ${icon('arrow-right', 14)}`;
    updateProgress();
    updateQuiz();
    content.scrollTop = 0;
    if (focus) content.querySelector('h3').focus({ preventScroll: true });
    list.children[index].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const data = button.dataset;
    const item = lessons[index];
    if ('lesson' in data) show(Number(data.lesson));
    else if ('next' in data) show(index + 1);
    else if ('prev' in data) show(index - 1);
    else if ('go' in data) navigate(item.go[0]);
    else if ('practice' in data) practice();
    else if ('choice' in data) {
      const answer = Number(data.choice);
      answers.set(item.id, answer);
      updateQuiz();
      content.querySelector('.learn-quiz').scrollIntoView({ block: 'nearest' });
      if (answer === item.correct && !completed.has(item.id)) {
        completed.add(item.id);
        updateProgress();
        mark(item.id);
      }
    }
  });
  show(index, false);
}
