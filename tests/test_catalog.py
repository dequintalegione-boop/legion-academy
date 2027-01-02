"""Browser regression checks. Uses local fixtures only, including Google CSV responses."""
import csv
import functools
import io
import json
import os
import threading
import unittest
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
COURSES = (ROOT / "data/courses.csv").read_text()
SETTINGS = (ROOT / "data/settings.csv").read_text()
PUBLISHED = "https://docs.google.com/spreadsheets/d/e/test/pubhtml?gid="
EXPECTED = json.loads((ROOT / 'data/participants.json').read_text())['counts']


def write_csv(rows):
    buf = io.StringIO(newline="")
    writer = csv.writer(buf)
    writer.writerows(rows)
    return buf.getvalue()


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Catalog(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Reproduce a repository subdirectory independently of the checkout name.
        class Nested(Handler):
            def translate_path(self, path):
                if path.split("?")[0].startswith("/legion-academy/"):
                    return super().translate_path(path.removeprefix("/legion-academy"))
                return str(ROOT / ".missing")
        handler = functools.partial(Nested, directory=str(ROOT))
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.url = f"http://127.0.0.1:{cls.server.server_port}/legion-academy/"
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        self.ctx = self.browser.new_context(viewport={"width":1440,"height":900})
        self.page = self.ctx.new_page()
        self.page.route("https://cdn.stepik.net/**", lambda r: r.abort())
        self.errors = []
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        self.page.clock.install(time="2026-12-10T12:00:00Z")  # 2026-12-10 UTC
        self.remote_requests = []

    def tearDown(self):
        self.ctx.close()
        self.assertEqual(self.errors, [])

    def mock_sheets(self, courses, settings=SETTINGS, mime="text/csv"):
        config = {"courses":PUBLISHED+"12", "settings":PUBLISHED+"24"}
        self.page.route("**/config.js", lambda r: r.fulfill(content_type="text/javascript",
                       body="export const sheets="+json.dumps(config)))
        def remote(r):
            url = r.request.url
            self.remote_requests.append(url)
            self.assertIn(url, [PUBLISHED.replace("pubhtml","pub")+g+"&single=true&output=csv" for g in ["12","24"]])
            if "gid=12&" in url and courses is None:
                r.abort()
            else:
                is_courses = "gid=12&" in url
                r.fulfill(content_type=mime if is_courses else "text/csv",
                          body=courses if is_courses else settings,
                          headers={"Access-Control-Allow-Origin":"*"})
        self.page.route("https://docs.google.com/**", remote)

    def open(self):
        self.page.goto(self.url+"?debug")
        expect(self.page.locator("#filters button").first).to_be_visible()
        self.page.locator("#diagnostics summary").click()

    def test_local_data_links_and_ranking(self):
        rows = list(csv.DictReader(io.StringIO(COURSES)))
        self.assertEqual({r["id"] for r in rows},set(EXPECTED))
        self.open()
        expect(self.page.locator(".card")).to_have_count(17)
        self.assertEqual(self.page.locator(".course-link").evaluate_all("(a)=>a.map(l=>l.href)"), [r["ссылка"] for r in rows])
        self.assertEqual(self.page.locator(".rank-total").all_text_contents(), ["873 участников","622 участников","180 участников"])
        expect(self.page.locator("#snapshot")).to_contain_text("23 декабря 2026")
        expect(self.page.locator("#social")).to_be_hidden()
        expect(self.page.locator("#diagnostics")).to_contain_text("Ссылка не задана")
        expect(self.page.get_by_text("LEGION_ACADEMY",exact=True)).to_be_visible()

    def test_filters_keyboard_mobile_and_fresh_reload(self):
        self.open()
        self.page.keyboard.press("Control+Home")
        for w in [320,360,390,430,600,760,768,820,1024,1280,1440,1920]:
            self.page.set_viewport_size({"width":w,"height":844})
            self.assertLessEqual(self.page.evaluate("document.documentElement.scrollWidth"),w)
        self.page.set_viewport_size({"width":390,"height":844})
        self.page.emulate_media(reduced_motion="reduce")
        self.page.reload()
        self.page.keyboard.press("Tab")
        expect(self.page.locator(".skip")).to_be_focused()
        self.page.keyboard.press("Enter")
        expect(self.page).to_have_url(self.url+"?debug#catalog")
        self.page.locator("#price").select_option("Платный")
        expect(self.page.locator(".card")).to_have_count(7)
        chip = self.page.get_by_role("button",name="Программирование",exact=True)
        chip.focus()
        self.page.keyboard.press("Space")
        expect(chip).to_have_attribute("aria-pressed","true")
        expect(self.page.locator(".empty")).to_be_visible()
        self.page.locator("#price").select_option("Бесплатный")
        expect(self.page.locator(".card")).to_have_count(6)
        expect(self.page.locator(".rank-total").first).to_contain_text("873")
        self.assertEqual(self.page.evaluate("getComputedStyle(document.querySelector('h1')).animationName"),"none")

    def test_remote_csv_bom_quotes_safe_text_numeric_top(self):
        rows = list(csv.reader(io.StringIO(COURSES)))[:5]
        for r,n in zip(rows[1:],["9","100","31","900"]):
            r[5] = n
        rows[1][1] = 'Один, "два"\n<img src=x onerror=alert(1)>'
        rows[4][6] = "нет"
        self.mock_sheets("\ufeff"+write_csv(rows),SETTINGS.replace("telegram,", "telegram,https://t.me/legion_test").replace("vk,", "vk,javascript:bad"))
        self.open()
        expect(self.page.locator(".card")).to_have_count(3)
        self.assertEqual(self.page.locator(".rank-total").all_text_contents(),["100 участников","31 участников","9 участников"])
        expect(self.page.locator(".card h3").first).to_contain_text('<img src=x onerror=alert(1)>')
        expect(self.page.locator("h3 img")).to_have_count(0)
        expect(self.page.locator("#social a")).to_have_count(1)
        self.assertEqual(len(self.remote_requests),2)

    def test_empty_and_all_hidden(self):
        rows = list(csv.reader(io.StringIO(COURSES)))
        for r in rows[1:]:
            r[6] = "Нет"
        for data in [write_csv(rows[:1]),write_csv(rows)]:
            with self.subTest(data=data[:20]):
                self.page.unroute_all()
                self.mock_sheets(data, "ключ,значение\n")
                self.open()
                expect(self.page.locator(".card")).to_have_count(0)
                expect(self.page.locator(".empty")).to_be_visible()
                expect(self.page.locator("#popular")).to_be_hidden()
                expect(self.page.locator("#offer")).to_be_hidden()

    def test_failures_use_local_catalog(self):
        for data,mime in [(None,"text/csv"),("<html>Login</html>","text/csv"),("x","text/html"),("id,название\n1,а","text/csv"),('id,"abc','text/csv')]:
            with self.subTest(data=data):
                self.page.unroute_all()
                self.mock_sheets(data,mime=mime)
                self.open()
                expect(self.page.locator(".card")).to_have_count(17)
                expect(self.page.locator("#diagnostics")).to_contain_text("Курсы — Локальный CSV")
                expect(self.page.locator("#diagnostics")).to_contain_text("Настройки — Google CSV")

    def test_invalid_rows_and_urls(self):
        rows = list(csv.reader(io.StringIO(COURSES)))[:5]
        rows[1][-1] = "https://stepik.org.evil.test/course/310823/promo"
        rows[2][-1] = "javascript:alert(1)"
        rows[3][6] = "опечатка"
        self.mock_sheets(write_csv(rows))
        self.open()
        expect(self.page.locator(".card")).to_have_count(1)
        expect(self.page.locator("#diagnostics")).to_contain_text("некорректных строк: 3")
        self.page.unroute_all()
        self.page.route("**/config.js",lambda r:r.fulfill(content_type="text/javascript",body="export const sheets={courses:'https://evil.test/pub?gid=12',settings:''};"))
        self.open()
        expect(self.page.locator(".card")).to_have_count(17)
        expect(self.page.locator("#diagnostics")).to_contain_text("Нужна ссылка")

    def test_invalid_settings_fall_back_and_coupon_copies(self):
        self.mock_sheets(COURSES, "<html>Sign in</html>")
        self.ctx.grant_permissions(["clipboard-read", "clipboard-write"])
        self.open()
        expect(self.page.locator("#diagnostics")).to_contain_text("Настройки — Локальный CSV")
        expect(self.page.locator("#social")).to_be_hidden()
        self.page.locator("#copy").click()
        expect(self.page.locator("#copy-status")).to_have_text("Промокод скопирован")
        self.assertEqual(self.page.evaluate("navigator.clipboard.readText()"), "LEGION_ACADEMY")

    def test_details_and_count_snapshot(self):
        self.page.clock.set_system_time("2026-12-24T16:00:00Z")
        data = {"updated":"2026-12-24T13:15:00+00:00","counts":dict(EXPECTED)}
        data["counts"].update({"310823":0, "310825":1001})
        self.page.route("**/participants.json", lambda r:r.fulfill(json=data))
        self.page.emulate_media(reduced_motion="reduce")
        self.open()
        expect(self.page.locator("#snapshot")).to_contain_text("24 декабря")
        expect(self.page.locator(".rank-row").first).to_have_attribute("href","https://stepik.org/course/310825/promo")
        expect(self.page.locator(".card .audience").first).to_have_text("0 участников")
        for w in (320,390,768,1440):
            self.page.set_viewport_size({"width":w,"height":800})
            for i in range(17):
                card = self.page.locator(".card").nth(i)
                button = card.locator("button")
                if w == 390:
                    card.locator(".cover").click(force=True)
                else:
                    button.focus()
                    self.page.keyboard.press("Enter")
                dialog = self.page.locator("dialog")
                expect(dialog).to_be_visible()
                expect(dialog.locator("ul li")).to_have_count(3)
                self.assertGreaterEqual(dialog.locator("ol li").count(),3)
                expect(dialog.locator("a")).to_have_attribute("href",card.locator("a").get_attribute("href"))
                expect(dialog.locator(".audience")).to_contain_text(card.locator(".audience").inner_text())
                self.assertTrue(dialog.evaluate("(d)=>[d,d.querySelector('#course-panel'),document.documentElement].every(n=>n.scrollWidth<=n.clientWidth)"))
                self.page.keyboard.press("Escape")
                expect(button).to_be_focused()

    def test_teachers(self):
        snapshot = json.loads((ROOT / "data/teachers.json").read_text())
        snapshot["updated"] = "2026-12-09T10:10:00+00:00"
        snapshot["profiles"]["1057568903"]["followers"] = 0
        self.page.route("**/teachers.json", lambda r: r.fulfill(json=snapshot))
        self.open()
        expect(self.page.locator(".teacher")).to_have_count(3)
        expect(self.page.locator("#teacher-date")).to_contain_text("15:10")
        expect(self.page.locator(".teacher .audience").last).to_have_text("0 подписчиков")
        for i, key in enumerate(snapshot["profiles"]):
            button = self.page.locator(".teacher-open").nth(i)
            button.focus()
            self.page.keyboard.press("Enter")
            expect(self.page.locator("dialog a")).to_have_attribute("href", f"https://stepik.org/users/{key}/profile")
            self.page.keyboard.press("Escape")
            expect(button).to_be_focused()
        self.page.route("**/teachers.json", lambda r: r.abort())
        self.page.reload()
        expect(self.page.locator(".teacher .audience").first).to_contain_text("недоступно")
        expect(self.page.locator(".card")).to_have_count(17)

    def test_bad_snapshot(self):
        self.page.clock.set_system_time("2026-12-24T16:00:00Z")
        self.page.route("**/participants.json",lambda r:r.fulfill(json={"updated":"2026-12-24T13:00:00+00:00","counts":{**EXPECTED,"310823":-1}}))
        self.open()
        expect(self.page.locator("#snapshot")).to_contain_text("23 декабря")
        expect(self.page.locator(".card .audience").first).to_have_text("24 участника")

    def test_coupon_expiry_while_open_and_on_reload(self):
        self.page.clock.pause_at("2027-01-10T18:58:59Z")
        self.open()
        expect(self.page.locator("#offer")).to_be_visible()
        self.page.clock.fast_forward(1100)
        expect(self.page.locator("#offer")).to_be_hidden()
        self.page.reload()
        expect(self.page.locator(".card")).to_have_count(17)
        expect(self.page.locator("#offer")).to_be_hidden()


if __name__ == "__main__":
    unittest.main()
