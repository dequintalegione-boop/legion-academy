const columns = ['id', 'название', 'категория', 'описание', 'формат', 'участники', 'показывать', 'ссылка'];
const drafts = new Set(['310825', '310655', '249259']);
const prices = new Map([['бесплатный', 'Бесплатный'], ['платный', 'Платный']]);
const visible = new Set(['да', 'true', '1']);
const hidden = new Set(['', 'нет', 'false', '0']);

export function sheetURL(value) {
  const url = new URL(value);
  const path = url.pathname.match(/^\/spreadsheets\/d\/e\/([\w-]+)\/(pubhtml|pub)\/?$/);
  const gid = url.searchParams.get('gid') ?? new URLSearchParams(url.hash.slice(1)).get('gid');
  if (url.origin !== 'https://docs.google.com' || url.username || url.password || !path || !/^\d+$/.test(gid ?? '')) {
    throw Error('Нужна ссылка на опубликованный лист Google Таблиц с числовым gid');
  }
  return `https://docs.google.com/spreadsheets/d/e/${path[1]}/pub?gid=${gid}&single=true&output=csv`;
}

export function parseCSV(raw, required) {
  const input = raw.replace(/^\uFEFF/, '');
  if (/^\s*</.test(input)) throw Error('Вместо CSV получен HTML');
  const rows = [];
  let row = [], field = '', quoted = false, closed = false;
  function endField() {
    row.push(field.trim());
    field = '';
    closed = false;
  }
  function endRow() {
    endField();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  }
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (input[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === ',') endField();
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      endRow();
    } else if (closed && /[ \t]/.test(ch)) continue;
    else if (closed || (ch === '"' && field.length)) throw Error('Ошибка кавычек в CSV');
    else if (ch === '"') quoted = true;
    else field += ch;
  }
  if (quoted) throw Error('В CSV не закрыта кавычка');
  endRow();
  const headers = (rows.shift() || []).map(h => h.toLowerCase());
  if (!required.every(h => headers.includes(h)) || new Set(headers).size !== headers.length) {
    throw Error('Проверьте строку заголовков листа');
  }
  return rows.map(r => {
    if (r.length !== headers.length) throw Error('В строке CSV неверное число полей');
    return Object.fromEntries(headers.map((h, i) => [h, r[i]]));
  });
}

function readCourses(raw) {
  const items = [], seen = new Set();
  let skipped = 0;
  for (const row of parseCSV(raw, columns)) {
    const id = row.id;
    const flag = row.показывать.toLowerCase();
    if (drafts.has(id) || hidden.has(flag)) continue;
    const price = prices.get(row.формат.toLowerCase());
    const link = price === 'Платный' ? `https://stepik.org/a/${id}` : `https://stepik.org/course/${id}/promo`;
    const count = Number(row.участники);
    if (!visible.has(flag) || !price || !/^\d+$/.test(id) || seen.has(id) ||
      !row.название || !row.категория || !row.описание || !/^\d+$/.test(row.участники) ||
      !Number.isSafeInteger(count) || row.ссылка !== link) { skipped++; continue; }
    seen.add(id);
    items.push({id, title:row.название, category:row.категория, description:row.описание, price, count, link});
  }
  return {data:items, note:skipped ? `Пропущено некорректных строк: ${skipped}.` : ''};
}

function readSettings(raw) {
  const entries = parseCSV(raw, ['ключ', 'значение']).map(r => [r.ключ, r.значение]);
  return {data:Object.fromEntries(entries), note:''};
}

async function requestCSV(url, read) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {signal:controller.signal, credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store'});
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    if (/html/i.test(response.headers.get('Content-Type') || '')) throw Error('Сервер вернул HTML');
    return read(await response.text());
  } finally { clearTimeout(timer); }
}

export async function loadSheet(key, configured) {
  const read = key === 'courses' ? readCourses : readSettings;
  let reason = 'Ссылка не задана.';
  if (configured) {
    try {
      const result = await requestCSV(sheetURL(configured), read);
      return {...result, source:'Google CSV', remote:true};
    } catch (e) { reason = e.name === 'AbortError' ? 'Истекло время ожидания.' : e.message; }
  }
  const result = await requestCSV(`./data/${key}.csv`, read);
  return {...result, source:`Локальный CSV. ${reason}`, remote:false};
}
