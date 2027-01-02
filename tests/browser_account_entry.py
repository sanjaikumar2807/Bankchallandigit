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
                    page.set_default_timeout(20000)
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

    def test_camera_account_barcode(self):
        import base64
        svg = base64.b64encode(Path('static/demo-account.svg').read_bytes()).decode()
        with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
            for url in [self.live_server_url, Path('index.html').resolve().as_uri()]:
                with self.subTest(url=url):
                    page = browser.new_page()
                    page.goto(url, wait_until='domcontentloaded')
                    page.locator('button[onclick*="deposit"]').first.click()
                    page.evaluate("""async src => {
                        const img = new Image();
                        img.src = src;
                        await img.decode();
                        const frame = document.createElement('canvas');
                        frame.width = 1200;
                        frame.height = 600;
                        const ctx = frame.getContext('2d');
                        ctx.fillStyle = 'white';
                        ctx.fillRect(0,0,1200,600);
                        ctx.drawImage(img,60,100,1080,400);
                        setInterval(() => ctx.drawImage(img,60,100,1080,400), 100);
                        navigator.mediaDevices.getUserMedia = async () => frame.captureStream(10);
                    }""", 'data:image/svg+xml;base64,' + svg)
                    page.locator('.scan-btn').first.click()
                    expect(page.locator('#account-number')).to_have_value('026001000034228')
                    expect(page.locator('#confirm-account-number')).to_have_value('026001000034228')
                    expect(page.locator('#account-holder-name')).to_have_value('MR.CHANDRU A E')
                    expect(page.locator('#scanner-section')).to_be_hidden()
                    page.close()
