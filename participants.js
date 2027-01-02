import {latestSnapshot} from './snapshots.js';

export async function participants(courses, csvDate) {
  const latest = await latestSnapshot('participants.json', ({counts}) =>
    counts && !Array.isArray(counts) && typeof counts === 'object' &&
    Object.entries(counts).every(([id,n]) => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(n) && n >= 0) &&
    courses.every(course => Object.hasOwn(counts,course.id))
  );
  if (!latest || latest.updated.slice(0,10) < csvDate) return csvDate;
  for (const course of courses) course.count = latest.counts[course.id];
  return latest.updated.slice(0,10);
}
