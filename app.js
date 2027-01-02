import {latestSnapshot} from './snapshots.js';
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

const teams = [
  {
    id:'942502890', name:'Legion Academy', initials:'LA', area:'Академия',
    summary:'Основной профиль команды. Здесь собраны все направления Legion Academy.',
    description:'Команда объединяет специалистов по программированию, финансам, управлению и саморазвитию. В каталоге академии можно сравнить программы и перейти к нужному курсу по прямой ссылке.',
    topics:['Финансы и инвестиции', 'Управление', 'Саморазвитие', 'Цифровые инструменты']
  },
  {
    id:'1057568569', name:'Legion Academy | Code', initials:'</>', area:'Программирование',
    summary:'Курсы по программированию от первых строк кода до собственных приложений.',
    description:'Команда Code разбирает программирование на практических проектах. В курсах по JavaScript вы соберёте каталог игр и доску заявок, а на Python разработаете серверную часть сервиса записи.',
    topics:['JavaScript', 'Python и FastAPI', 'C++', 'Веб-приложения']
  },
  {
    id:'1057568903', name:'VLegion_Tech', initials:'VT', area:'Техника',
    summary:'Устройство компьютеров, комплектующие и технологии с точки зрения мастера по ремонту.',
    description:'Техническое направление академии ведёт специалист по ремонту компьютеров и другой техники. Здесь разбирают, из чего состоит компьютер, за что отвечают его компоненты и как они работают вместе.',
    topics:['Устройство компьютера', 'Комплектующие', 'Технологии']
  }
];

function validTeachers({profiles}) {
  return profiles && Object.keys(profiles).length === teams.length && teams.every(({id}) => {
    const entry = profiles[id];
    return typeof entry?.name === 'string' && entry.name.trim() && entry.name.length <= 100 &&
      Number.isSafeInteger(entry.followers) && entry.followers >= 0;
  });
}

function portrait(team) {
  const frame = el('span','portrait',team.initials);
  frame.setAttribute('aria-hidden','true');
  const url = team.avatar;
  if (typeof url === 'string' && url.startsWith('https://cdn.stepik.net/media/users/' + team.id + '/') &&
      /^https:\/\/cdn\.stepik\.net\/media\/users\/\d+\/[\w-]+\/avatar\.(png|jpe?g|webp)$/.test(url)) {
    const image = el('img');
    image.alt = '';
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => image.remove();
    image.src = url;
    frame.append(image);
  }
  return frame;
}

function followers(team) {
  if (team.followers == null) return 'Число подписчиков недоступно';
  const noun = {one:'подписчик', few:'подписчика', many:'подписчиков'}[plural.select(team.followers)];
  return team.followers.toLocaleString('ru') + ' ' + noun;
}

function showTeacher(team) {
  const title = el('h2','',team.name);
  title.id = 'course-name';
  const panel = $('course-panel');
  const tags = el('ul','teacher-tags');
  for (const topic of team.topics) tags.append(el('li','',topic));
  panel.replaceChildren(portrait(team), title, el('p','audience',followers(team)),
    el('p','overview',team.description), tags, el('p','teacher-date',$('teacher-date').textContent));
  const link = el('a','course-link','Открыть профиль на Stepik');
  link.href = 'https://stepik.org/users/' + team.id + '/profile';
  link.append(el('span','external-arrow'));
  $('course-action').replaceChildren(link);
  dialog.showModal();
  panel.scrollTop = 0;
}

async function renderTeachers() {
  const data = await latestSnapshot('teachers.json', validTeachers);
  const format = new Intl.DateTimeFormat('ru', {
    dateStyle:'long', timeStyle:'short', timeZone:'Asia/Yekaterinburg'
  });
  $('teacher-date').textContent = data
    ? 'Снимок Stepik · ' + format.format(new Date(data.updated)) + ' (UTC+5)'
    : 'Статистика Stepik временно недоступна';
  for (const team of teams) {
    const entry = data?.profiles[team.id];
    const profile = {...team, name:entry?.name ?? team.name, followers:entry?.followers, avatar:entry?.avatar};
    const card = el('article','teacher');
    const heading = el('div','teacher-heading');
    heading.append(portrait(profile),el('span','course-category',team.area));
    const open = el('button','teacher-open','О профиле');
    open.setAttribute('aria-haspopup','dialog');
    open.setAttribute('aria-label','О профиле ' + profile.name);
    open.append(el('span','', '→'));
    open.onclick = () => {
      open.focus({preventScroll:true});
      showTeacher(profile);
    };
    card.append(heading,el('h3','',profile.name),el('p','audience',followers(profile)),
      el('p','desc',team.summary),open);
    $('teachers-grid').append(card);
  }
}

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

const teachersReady = renderTeachers();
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
await teachersReady;
if (location.hash === '#teachers') $('teachers').scrollIntoView({behavior:'instant'});
