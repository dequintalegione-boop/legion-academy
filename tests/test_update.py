import shutil
import tempfile
import unittest
from pathlib import Path

from scripts.update_counts import count_for, update, DATA


class Snapshot(unittest.TestCase):
    def test_public_record(self):
        item = dict(id=1, learners_count=0, is_paid=False, is_public=True, is_enabled=True,
                    is_active=True, is_archived=False, became_published_at='2026-12-12')
        self.assertEqual(count_for('1', False, {'courses':[item]}), 0)
        for bad in [dict(id=2), dict(is_public=False), dict(is_active=False),
                    dict(learners_count=False), dict(learners_count=-2), dict(learners_count='9')]:
            with self.assertRaises(ValueError):
                count_for('1', False, {'courses':[{**item, **bad}]})

    def test_keep_last_good(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            shutil.copy(DATA / 'courses.csv', path)
            update(path, lambda *_: 0)
            last = (path / 'participants.json').read_bytes()
            def offline(key, paid):
                if key == '310825':
                    raise OSError('offline')
                return 45
            with self.assertRaises(OSError):
                update(path, offline)
            self.assertEqual(last, (path / 'participants.json').read_bytes())


class TeacherSnapshot(unittest.TestCase):
    def test_only_public_fields_and_zero(self):
        from scripts.update_teachers import public_profile
        user = dict(id=1, full_name='Team .', followers_count=0, is_author=False,
                    avatar='https://example.org/untrusted.png', details='Ignored')
        self.assertEqual(public_profile(1, {'users':[user]}),
                         dict(name='Team', followers=0, avatar=''))
        for invalid in (None, False, -3, '0'):
            with self.assertRaises(ValueError):
                public_profile(1, {'users':[{**user, 'followers_count':invalid}]})

    def test_failed_profile_keeps_both_files(self):
        from scripts.update_teachers import PROFILE_IDS, update as refresh
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            for name in ('participants.json', 'teachers.json'):
                shutil.copy(DATA / name, path)
            def offline(key):
                if key == PROFILE_IDS[-1]:
                    raise OSError('offline')
                return dict(name='Team', followers=15, avatar='')
            with self.assertRaises(OSError):
                refresh(path, offline)
            for name in ('participants.json', 'teachers.json'):
                self.assertEqual((path / name).read_bytes(), (DATA / name).read_bytes())
