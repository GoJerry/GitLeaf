'use strict';

(() => {
  const $ = (query) => document.querySelector(query);
  const root = 'https://github.com/GoJerry/GitLeaf';
  const release = root + '/releases/latest/download/';
  const langKey = 'gitleaf-site-lang';
  const locale = new URL(location.href).searchParams.get('lang');
  let saved;
  try {
    saved = localStorage.getItem(langKey);
  } catch {}
  const active = [locale, saved].find((lang) => ['en', 'zh'].includes(lang));
  let english = active ? active === 'en' : !navigator.language.toLowerCase().startsWith('zh');
  const translate = (zh, en) => (english ? en : zh);
  const desktopMac =
    /Mac/i.test(navigator.userAgentData?.platform || navigator.platform) && navigator.maxTouchPoints < 2;
  const labels = [...document.querySelectorAll('[data-en]')].map((node) => [node, node.textContent]);
  const shots = {
    diff: ['GitLeaf 双栏差异对照', 'Side-by-side code review in GitLeaf'],
    code: ['完整源码与函数大纲', 'Full source and function outline'],
    lesson: ['Git 学习中心的暂存与提交课程', 'Staging and committing lesson in the learning center'],
  };
  let screenshot = 'diff';
  const shotButtons = [...document.querySelectorAll('[data-shot]')];
  const menu = $('#mobileMenu');

  function renderShot() {
    const image = $('#shot');
    const path = 'images/' + screenshot + '.png';
    if (image.getAttribute('src') !== path) image.src = path;
    image.alt = translate(...shots[screenshot]);
    for (const item of shotButtons) item.setAttribute('aria-pressed', String(item.dataset.shot === screenshot));
  }

  function downloadLink(anchor, label, asset, icon) {
    anchor.href = release + asset;
    anchor.querySelector('span').textContent = label;
    anchor.querySelector('use').setAttribute('href', '#i-' + icon);
  }

  // A Mac user agent can conceal the CPU type. Keep the Intel link visible even on Apple Silicon.
  function setDownloads() {
    const arm = translate('Apple 芯片', 'Apple Silicon');
    downloadLink(
      $('#quick'),
      desktopMac ? 'Mac · ' + arm : translate('下载 Windows 版', 'Download for Windows'),
      desktopMac ? 'GitLeaf-macOS-arm64.zip' : 'GitLeaf-Windows-x64.zip',
      desktopMac ? 'apple' : 'windows'
    );
    $('#moreOS').textContent = desktopMac ? translate('其他平台', 'Also for') : 'macOS';
    downloadLink(
      $('#appleLink'),
      desktopMac ? 'Windows x64' : arm,
      desktopMac ? 'GitLeaf-Windows-x64.zip' : 'GitLeaf-macOS-arm64.zip',
      desktopMac ? 'windows' : 'apple'
    );
    $('#intelLink').textContent = desktopMac ? 'Intel Mac' : 'Intel';
    $('#intelLink').setAttribute('aria-label', translate('下载 Intel Mac 版', 'Download for Intel Mac'));
  }

  function translatePage() {
    document.documentElement.lang = english ? 'en' : 'zh-CN';
    document.title = translate(
      'GitLeaf · 轻量开源 Git 客户端',
      'GitLeaf · Open-source Git GUI for Windows and Mac'
    );
    for (const [node, zh] of labels) node.textContent = translate(zh, node.dataset.en);
    $('#lang span').textContent = english ? '中文' : 'EN';
    $('#lang span').lang = english ? 'zh-CN' : 'en';
    $('#lang').setAttribute('aria-label', english ? '切换至中文' : 'Switch to English');
    for (const a of document.querySelectorAll('a.guide'))
      a.href = root + '/blob/main/docs/guide.' + translate('zh-CN', 'en') + '.md';
    setDownloads();
    renderShot();
    window.GitLeafDemo?.setLanguage(english);
  }

  function toggleMenu(open) {
    $('#nav').classList.toggle('open', open);
    menu.setAttribute('aria-expanded', String(open));
    menu.querySelector('use').setAttribute('href', open ? '#i-close' : '#i-menu');
  }
  menu.onclick = () => toggleMenu(menu.getAttribute('aria-expanded') !== 'true');
  document.addEventListener('click', (event) => {
    if (!menu.contains(event.target)) toggleMenu(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') toggleMenu(false);
  });
  $('#lang').onclick = () => {
    english = !english;
    const lang = english ? 'en' : 'zh';
    try {
      localStorage.setItem(langKey, lang);
    } catch {}
    if (location.protocol.startsWith('http')) {
      const url = new URL(location.href);
      url.searchParams.set('lang', lang);
      history.replaceState(null, '', url);
    }
    translatePage();
  };
  for (const item of shotButtons)
    item.onclick = () => {
      screenshot = item.dataset.shot;
      renderShot();
    };
  const lightbox = $('#lightbox');
  $('#enlarge').onclick = () => {
    $('#lightbox img').src = $('#shot').src;
    $('#lightbox img').alt = $('#shot').alt;
    lightbox.showModal();
  };
  lightbox.onclick = (e) => {
    if (e.target === lightbox || e.target.closest('button')) lightbox.close();
  };
  translatePage();
  // Preserve links from the first offline tour.
  if (['#downloads', '#screens'].includes(location.hash))
    $(location.hash === '#downloads' ? '#download' : '#tour').scrollIntoView();
})();
