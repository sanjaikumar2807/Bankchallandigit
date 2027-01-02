from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from playwright.sync_api import sync_playwright, expect
import os


class CashEntryTests(StaticLiveServerTestCase):
    def test_cash_entry(self):
        with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
            page = browser.new_page()
            page.set_default_timeout(5000)
            page.add_init_script("localStorage.setItem('accessibility-voice','false')")
            page.goto(os.getenv('CHECK_SITE',self.live_server_url),wait_until='domcontentloaded')
            page.locator('button[onclick*="deposit"]').first.click()
            page.locator('#account-number').fill('026001000034228')
            page.locator('[onclick="proceedToAmount()"]').click()
            expect(page.locator('#cash-details-method-btn')).to_be_hidden()
            page.locator('[data-denom="500"] .plus').click()
            page.locator('#denom-200').fill('1')
            page.locator('#coins-rs-input').fill('3')
            page.locator('#coins-paise-input').fill('50')
            expect(page.locator('#cash-total-count')).to_have_text('2')
            expect(page.locator('.deposit-total strong')).to_have_text('₹703.50')
            for width, lang in [(1366,'en'),(390,'ta'),(360,'te'),(320,'hi')]:
                page.set_viewport_size({'width':width,'height':900})
                page.evaluate('lang => challanApp.changeLanguage(lang)',lang)
                panel = page.locator('#cash-details-input')
                if lang == 'ta':
                    expect(page.locator('.notes-panel h3')).to_have_text('ரூபாய் நோட்டுகள்')
                if os.getenv('CASH_PREVIEW'):
                    page.evaluate('window.scrollTo(0,0)')
                    page.screenshot(path=f'tmp/cash-{width}.png')
                self.assertTrue(panel.evaluate("p => p.scrollWidth <= p.clientWidth+1"),width)
                self.assertTrue(page.locator('.notes-panel').evaluate("p => p.scrollWidth <= p.clientWidth+1"),width)
            page.locator('.notes-panel header button').click()
            expect(page.locator('.deposit-total strong')).to_have_text('₹0.00')
            page.locator('#denom-500').fill('2')
            page.locator('[data-denom="500"] .minus').click()
            page.locator('[onclick="proceedToConfirmation()"]').click()
            expect(page.locator('#confirm-amount')).to_have_text('₹500')
