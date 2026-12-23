import {participants} from './participants.js';
import {sheets} from './config.js';
import {loadSheet} from './sources.js';


// Add the Legion Academy site code from GoatCounter Settings → Sites.
const goatCounterSite = 'legion-academy';

function startAnalytics() {
  if (!goatCounterSite ||
      location.origin !== 'https://dequintalegione-boop.github.io' ||
      !['/legion-academy/', '/legion-academy/index.html'].includes(location.pathname) ||
      new URLSearchParams(location.search).has('debug')) return;
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://gc.zgo.at/count.js';
  script.dataset.goatcounter = 'https://' + goatCounterSite + '.goatcounter.com/count';
  script.dataset.goatcounterSettings = JSON.stringify({path:'/legion-academy/', no_events:true});
  document.head.append(script);

  function trackCourseLink(event) {
    if (event.defaultPrevented || (event.type === 'auxclick' && event.button !== 1)) return;
    const link = event.target instanceof Element && event.target.closest('a[data-course-id]');
    if (!link || !/^\d+$/.test(link.dataset.courseId)) return;
    window.goatcounter?.count?.({
      path:'stepik-course-' + link.dataset.courseId,
      title:link.dataset.courseTitle,
      event:true
    });
  }
  document.addEventListener('click', trackCourseLink);
  document.addEventListener('auxclick', trackCourseLink);
}
startAnalytics();

const $ = id => document.getElementById(id);
const art = new Map(Object.entries({
  'Программирование':'code', 'Финансы':'finance', 'Инструменты':'tools',
  'Управление':'people', 'Саморазвитие':'mind'
}));
const socialHosts = {
  telegram:['Telegram', 't.me'], vk:['ВКонтакте', 'vk.com'], youtube:['YouTube', 'www.youtube.com', 'youtube.com'],
  pinterest:['Pinterest', 'www.pinterest.com', 'pinterest.com'], tiktok:['TikTok', 'www.tiktok.com', 'tiktok.com'],
  threads:['Threads', 'www.threads.com', 'threads.com', 'www.threads.net', 'threads.net']
};
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const dateFormat = new Intl.DateTimeFormat('ru', {day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
let courses = [], category = null, heightAnimation, copyTimer, promoTimer;

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderRanking(stamp) {
  const top = [...courses].sort((a,b) => b.count - a.count || Number(a.id) - Number(b.id)).slice(0,3);
  const list = $('ranking');
  list.replaceChildren();
  top.forEach((course,i) => {
    const row = el('a','rank-row');
    row.href = course.link;
    row.dataset.courseId = course.id;
    row.dataset.courseTitle = course.title;
    const total = el('span','rank-total',course.count.toLocaleString('ru'));
    total.append(el('span','sr',' участников'));
    row.append(el('span','rank-num',String(i+1).padStart(2,'0')), el('span','rank-name',course.title), total);
    const li = el('li');
    li.append(row);
    list.append(li);
  });
  const date = /^\d{4}-\d\d-\d\d$/.test(stamp) && new Date(stamp);
  $('snapshot').textContent = date && Number.isFinite(+date) ? 'Снимок Stepik · ' + dateFormat.format(date) : 'По снимку числа участников Stepik';
  $('popular').hidden = !top.length;
}

function renderSocial(settings) {
  for (const [key,[label,...hosts]] of Object.entries(socialHosts)) {
    if (!settings[key]) continue;
    try {
      const u = new URL(settings[key]);
      if (u.protocol !== 'https:' || u.port || u.username || u.password || !hosts.includes(u.hostname) || u.pathname === '/') continue;
      const a = el('a','',label);
      a.href = u.href;
      $('social').append(a);
    } catch { /* Пустые и ошибочные ссылки не видны посетителю. */ }
  }
  $('social').hidden = !$('social').childElementCount;
}

function renderPromo(settings) {
  clearTimeout(promoTimer);
  const {promo_code:code, promo_percent:percent, promo_until:until} = settings;
  const end = Date.parse(until);
  const active = code && /^([1-9]\d?|100)$/.test(percent) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+05:00$/.test(until) && end > Date.now();
  $('offer').hidden = !active;
  if (!active) return;
  $('offer-title').textContent = `Скидка ${percent}% на платные курсы`;
  const day = dateFormat.format(new Date(until.slice(0,10)));
  $('offer-date').textContent = `По промокоду до ${day}, ${until.slice(11,16)} (UTC+5)`;
  $('copy').querySelector('span').textContent = code;
  $('copy').setAttribute('aria-label', 'Скопировать промокод ' + code);
  promoTimer = setTimeout(() => renderPromo(settings), Math.min(end - Date.now(), 2_000_000_000));
}

$('copy').addEventListener('click', async () => {
  const text = $('copy').querySelector('span').textContent;
  try {
    await navigator.clipboard.writeText(text);
    $('copy-status').textContent = 'Промокод скопирован';
    $('copy').classList.add('copied');
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { $('copy').classList.remove('copied'); $('copy-status').textContent = ''; }, 1800);
  } catch {
    const range = document.createRange();
    range.selectNodeContents($('copy').querySelector('span'));
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    $('copy-status').className = 'manual-copy';
    $('copy-status').textContent = 'Код выделен. Выберите «Копировать».';
  }
});

const dialog = $('course-dialog');
const plural = new Intl.PluralRules('ru');
function audience(course) {
  const noun = {one:'участник', few:'участника', many:'участников'}[plural.select(course.count)];
  return course.count.toLocaleString('ru') + ' ' + noun;
}

function showCourse(course, link) {
  const info = details[course.id];
  const panel = $('course-panel');
  const title = el('h2','',course.title);
  title.id = 'course-name';
  const meta = el('div','course-meta');
  meta.append(el('span','course-category',course.category),el('span','chip',course.price));
  panel.replaceChildren(meta, title, el('p','audience',audience(course) + ' · ' + $('snapshot').textContent),
    el('p','overview',course.description));
  if (info) {
    const columns = el('div','program');
    for (const [heading,tag,items] of [['Чему вы научитесь','ul',info.skills],['Разделы курса','ol',info.topics]]) {
      const section = el('section');
      const list = el(tag);
      for (const item of items) list.append(el('li','',item));
      section.append(el('h3','',heading),list);
      columns.append(section);
    }
    panel.append(columns);
  }
  $('course-action').replaceChildren(link.cloneNode(true));
  dialog.showModal();
  panel.scrollTop = 0;
}

$('close-course').onclick = () => dialog.close();
dialog.addEventListener('click',event => {
  if (event.target === dialog) dialog.close();
});

function card(course) {
  const article = el('article','card');
  const cover = el('div','cover'), img = el('img');
  img.src = './assets/' + (art.get(course.category) || 'mind') + '.svg';
  img.alt = '';
  cover.append(img);
  const body = el('div','course-body'), meta = el('div','course-meta');
  meta.append(el('span','course-category',course.category),el('span','chip' + (course.price === 'Платный' ? ' paid' : ''),course.price));
  const link = el('a','course-link','Открыть на Stepik');
  link.href = course.link;
  link.dataset.courseId = course.id;
  link.dataset.courseTitle = course.title;
  link.setAttribute('aria-label','Открыть на Stepik: ' + course.title);
  const arrow = el('span','external-arrow');
  arrow.setAttribute('aria-hidden','true');
  link.append(arrow);
  const open = el('button','learn-more','Подробнее');
  open.type = 'button';
  open.setAttribute('aria-haspopup','dialog');
  open.setAttribute('aria-label','Подробнее о курсе «' + course.title + '»');
  open.onclick = () => {
    open.focus({preventScroll:true});
    showCourse(course, link);
  };
  const actions = el('div','card-actions');
  actions.append(open, link);
  body.append(meta,el('h3','',course.title),el('p','audience',audience(course)),
    el('p','desc',course.description),actions);
  article.append(cover,body);
  return article;
}

const observer = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
  for (const entry of entries) if (entry.isIntersecting) {
    if (!reduce.matches) entry.target.animate([{opacity:.55,transform:'translateY(8px)'},{opacity:1,transform:'none'}],{duration:300});
    observer.unobserve(entry.target);
  }
}, {rootMargin:'40px'}) : null;

function renderGrid(animate = true) {
  const grid = $('grid');
  const old = grid.getBoundingClientRect().height;
  heightAnimation?.cancel();
  observer?.disconnect();
  const matches = courses.filter(c => (!category || c.category === category) && ($('price').value === 'Все' || c.price === $('price').value));
  const cards = matches.map(card);
  grid.replaceChildren(...cards);
  if (!cards.length) grid.append(el('p','empty',courses.length ? 'В этой подборке пока нет курсов. Попробуйте другую стоимость или направление.' : 'В каталоге пока нет опубликованных курсов.'));
  $('count').textContent = 'Найдено курсов: ' + matches.length;
  cards.forEach(n => observer?.observe(n));
  if (animate && !reduce.matches && old) {
    const next = grid.getBoundingClientRect().height;
    heightAnimation = grid.animate([{height:old+'px',overflow:'clip'},{height:next+'px',overflow:'clip'}],{duration:290,easing:'ease-out'});
  }
}

function renderFilters() {
  for (const value of [null,...new Set(courses.map(c => c.category))]) {
    const button = el('button','filter',value || 'Все курсы');
    button.type = 'button';
    if (!value) {
      button.append(el('small','',courses.length));
      button.setAttribute('aria-label','Все курсы, ' + courses.length);
    }
    button.setAttribute('aria-pressed',String(value === category));
    button.addEventListener('click',() => {
      if (category === value) return;
      category = value;
      for (const item of $('filters').children) item.setAttribute('aria-pressed',String(item === button));
      renderGrid();
    });
    $('filters').append(button);
  }
  $('price').addEventListener('change',() => renderGrid());
}

const [catalog, config, program] = await Promise.allSettled([loadSheet('courses',sheets.courses), loadSheet('settings',sheets.settings),
  fetch('./data/details.json').then(r => r.json())]);
const details = program.value || {};
const diagnostics = $('diagnostics');
diagnostics.hidden = !new URLSearchParams(location.search).has('debug');
for (const [name,result] of [['Курсы',catalog],['Настройки',config]]) {
  const detail = result.status === 'fulfilled' ? result.value.source + ' ' + result.value.note : 'Ошибка загрузки локального CSV: ' + result.reason.message;
  diagnostics.querySelector('ul').append(el('li','',name + ' — ' + detail));
}
if (catalog.status === 'fulfilled') courses = catalog.value.data;
const settings = config.status === 'fulfilled' ? config.value.data : {};
if (settings.about) $('about-copy').textContent = settings.about;
const csvDate = catalog.value?.remote === config.value?.remote ? settings.snapshot || '' : '';
const stamp = await participants(courses, csvDate);
renderRanking(stamp);
renderSocial(settings);
renderPromo(settings);
document.addEventListener('visibilitychange',() => { if (!document.hidden) renderPromo(settings); });
renderFilters();
renderGrid(false);
if (catalog.status === 'rejected') $('grid').replaceChildren(el('p','empty','Не удалось загрузить каталог. Обновите страницу.'));
