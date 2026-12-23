const raw = 'https://raw.githubusercontent.com/dequintalegione-boop/legion-academy/main/data/participants.json';
const local = './data/participants.json';

async function readSnapshot(url, ids) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch(url, {cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer', signal:controller.signal});
    if (!response.ok) return null;
    const {updated, counts} = await response.json();
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00$/.test(updated) ||
        !Number.isFinite(Date.parse(updated)) || Date.parse(updated) > Date.now() + 300000 ||
        !counts || Array.isArray(counts) || typeof counts !== 'object' ||
        !Object.entries(counts).every(([id,n]) => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(n) && n >= 0) ||
        !ids.every(id => Object.hasOwn(counts,id))) return null;
    return {updated, counts};
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function participants(courses, csvDate) {
  const ids = courses.map(course => course.id);
  const urls = [local];
  if (location.hostname === 'dequintalegione-boop.github.io') urls.push(raw);
  const results = await Promise.all(urls.map(url => readSnapshot(url, ids)));
  const latest = results.filter(Boolean).sort((a,b) => b.updated.localeCompare(a.updated))[0];
  if (!latest || latest.updated.slice(0,10) < csvDate) return csvDate;
  for (const course of courses) course.count = latest.counts[course.id];
  return latest.updated.slice(0,10);
}
