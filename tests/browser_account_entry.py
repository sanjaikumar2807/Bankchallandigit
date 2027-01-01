from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from playwright.sync_api import sync_playwright, expect
from pathlib import Path
import re

class AccountEntryTests(StaticLiveServerTestCase):
    def test_manual_entry(self):
        with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
            for url in [self.live_server_url, Path("index.html").resolve().as_uri()]:
                with self.subTest(url=url):
                    page = browser.new_page()
                    page.set_default_timeout(3500)
                    page.goto(url, wait_until="domcontentloaded")
                    page.get_by_role("button", name=re.compile("Deposit")).first.click()
                    number = page.locator("#account-number")
                    confirm = page.locator("#confirm-account-number")
                    name = page.locator("#account-holder-name")
                    page.evaluate("""() => {
                        window.spoken = [];
                        window.voiceSystem.speak = text => window.spoken.push(text);
                    }""")
                    number.press_sequentially("026001000034")
                    expect(page.locator("#account-lookup-badge")).to_be_hidden()
                    number.press_sequentially("228")
                    expect(number).to_have_value("026001000034228")
                    expect(confirm).to_have_value("026001000034228")
                    expect(name).to_have_value("MR.CHANDRU A E")
                    self.assertEqual(page.evaluate("window.spoken"), ["Customer Mister Chandru A E verified"])
                    expect(page.get_by_text("Account verified: MR.CHANDRU A E", exact=True)).to_be_visible()
                    number.press("Backspace")
                    expect(confirm).to_have_value("")
                    expect(name).to_have_value("")
                    number.fill("026001000034228")
                    expect(confirm).to_have_value("026001000034228")
                    expect(name).to_have_value("MR.CHANDRU A E")
                    page.close()
