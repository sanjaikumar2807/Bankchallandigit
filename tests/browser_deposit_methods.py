import os

from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from playwright.sync_api import expect, sync_playwright


class DepositMethods(StaticLiveServerTestCase):
    def test_switch_and_edit(self):
        with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
            page = browser.new_page(viewport={'width':390, 'height':844})
            page.set_default_timeout(6000)
            page.add_init_script("localStorage.setItem('accessibility-voice','false')")
            page.goto(os.getenv('CHECK_SITE',self.live_server_url),wait_until='domcontentloaded')
            page.locator('button[onclick*="deposit"]').first.click()
            page.locator('#account-number').fill('026001000034228')
            page.locator('[onclick="proceedToAmount()"]').click()
            expect(page.locator('#keypad-input')).to_be_visible()
            expect(page.locator('.method-btn:visible')).to_have_count(4)
            for lang in ['ta','hi','te','en']:
                page.evaluate('lang=>challanApp.changeLanguage(lang)',lang)
                self.assertTrue(page.locator('.input-methods').evaluate('e=>e.scrollWidth<=e.clientWidth+1'))
            page.locator('[onclick="setAmount(500)"]').click()
            page.locator('#text-method-btn').click()
            expect(page.locator('#amount-text-input')).to_have_value('500')
            page.locator('#amount-text-input').fill('seven hundred')
            expect(page.locator('#amount-display')).to_have_text('700')
            page.locator('#cash-details-method-btn').click()
            page.locator('#keypad-method-btn').click()
            expect(page.locator('#amount-display')).to_have_text('700')
            page.locator('#voice-method-btn').click()
            expect(page.locator('#voice-input')).to_be_visible()
            page.evaluate("challanApp.processVoiceInput('five hundred')")
            expect(page.locator('#amount-display')).to_have_text('500')
            page.locator('#cash-details-method-btn').click()
            page.locator('#denom-200').fill('3')
            page.locator('[onclick="proceedToConfirmation()"]').click()
            expect(page.locator('#confirm-amount')).to_have_text('₹600')
            expect(page.locator('#confirm-cash-details')).to_be_visible()
            page.locator('#confirmation-screen .action-btn.secondary').click()
            expect(page.locator('#denom-200')).to_have_value('3')
            page.locator('#keypad-method-btn').click()
            expect(page.locator('#amount-display')).to_have_text('600')
            page.locator('[onclick="setAmount(100)"]').click()
            page.locator('[onclick="proceedToConfirmation()"]').click()
            expect(page.locator('#confirm-amount')).to_have_text('₹100')
            expect(page.locator('#confirm-cash-details')).to_be_hidden()
