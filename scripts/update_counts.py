"""Fetch one complete, public Stepik snapshot or leave the previous file intact."""
import csv
import json
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import urlopen

DATA = Path(__file__).resolve().parents[1] / 'data'


def count_for(course_id, paid, payload):
    course, = payload['courses']
    count = course['learners_count']
    if (course['id'] != int(course_id)
            or course['is_paid'] is not paid or not course['became_published_at']
            or course['is_archived'] is not False
            or any(course[k] is not True for k in ('is_public', 'is_enabled', 'is_active'))
            or type(count) is not int or not 0 <= count <= 2**53 - 1):
        raise ValueError(f'Invalid public record for {course_id}')
    return count


def fetch(course_id, paid):
    for attempt in range(3):
        try:
            with urlopen(f'https://stepik.org/api/courses/{course_id}', timeout=15) as response:
                return count_for(course_id, paid, json.load(response))
        except (OSError, ValueError, KeyError, TypeError):
            if attempt == 2:
                raise
            time.sleep(3 * (attempt + 1))


def update(data=DATA, read=fetch):
    counts = {}
    with (data / 'courses.csv').open(encoding='utf-8-sig', newline='') as source:
        for row in csv.DictReader(source, strict=True):
            key = row['id']
            if (not key.isascii() or not key.isdecimal() or str(int(key)) != key
                    or key in counts or row['формат'] not in ('Платный', 'Бесплатный')):
                raise ValueError('Invalid catalogue row')
            counts[key] = read(key, row['формат'] == 'Платный')
    if not counts:
        raise ValueError('Empty catalogue')
    stamp = datetime.now(timezone.utc).isoformat(timespec='seconds')
    temp = data / 'participants.tmp'
    temp.write_text(json.dumps(dict(updated=stamp, counts=counts), indent=2) + '\n')
    temp.replace(data / 'participants.json')
    print(stamp, len(counts), sum(counts.values()))


if __name__ == '__main__':
    try:
        update()
    except Exception:
        raise SystemExit('Snapshot rejected. Check public course availability and catalogue fields.') from None
