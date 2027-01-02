"""Keep an independent, complete snapshot of the three public Stepik profiles."""
import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import urlopen

DATA = Path(__file__).resolve().parents[1] / 'data'
PROFILE_IDS = (942502890, 1057568569, 1057568903)


def public_profile(profile_id, payload):
    user, = payload['users']
    name = user['full_name']
    count = user['followers_count']
    if (user['id'] != profile_id or not isinstance(name, str)
            or not 1 <= len(name.strip()) <= 100 or not name.isprintable()
            or re.search(r'[@<>]|https?://|\d{7}', name, re.I)
            or type(count) is not int or not 0 <= count <= 2**53 - 1):
        raise ValueError('Unexpected public profile')
    avatar = user.get('avatar') or ''
    if not re.fullmatch(rf'https://cdn\.stepik\.net/media/users/{profile_id}/[\w-]+/avatar\.(png|jpe?g|webp)', avatar):
        avatar = ''
    # Stepik sometimes uses a single period as the surname of a team.
    return {'name': name.strip().removesuffix(' .'), 'followers': count, 'avatar': avatar}


def fetch(profile_id):
    for attempt in range(3):
        try:
            with urlopen(f'https://stepik.org/api/users/{profile_id}', timeout=15) as response:
                return public_profile(profile_id, json.load(response))
        except (OSError, ValueError, KeyError, TypeError):
            if attempt == 2:
                raise
            time.sleep(3 * (attempt + 1))


def update(data=DATA, read=fetch):
    profiles = {str(key): read(key) for key in PROFILE_IDS}
    snapshot = {'updated': datetime.now(timezone.utc).isoformat(timespec='seconds'),
                'profiles': profiles}
    temp = data / 'teachers.tmp'
    temp.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temp.replace(data / 'teachers.json')


if __name__ == '__main__':
    try:
        update()
    except Exception:
        raise SystemExit('Profile update failed. Previous snapshot retained.') from None
