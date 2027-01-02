const mainData = 'https://raw.githubusercontent.com/dequintalegione-boop/legion-academy/main/data/';

async function readSnapshot(url, validate) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch(url, {
      cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer', signal:controller.signal
    });
    if (!response.ok) return null;
    const data = await response.json();
    const stamp = Date.parse(data.updated);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00$/.test(data.updated) ||
        !Number.isFinite(stamp) || stamp > Date.now() + 300000 || !validate(data)) return null;
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function latestSnapshot(file, validate) {
  const urls = ['./data/' + file];
  if (location.hostname === 'dequintalegione-boop.github.io') urls.push(mainData + file);
  const results = await Promise.all(urls.map(url => readSnapshot(url, validate)));
  return results.filter(Boolean).sort((a,b) => b.updated.localeCompare(a.updated))[0];
}
