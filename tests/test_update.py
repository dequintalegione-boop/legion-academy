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
