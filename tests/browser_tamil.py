from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from playwright.sync_api import sync_playwright
import os

class TamilVoiceTest(StaticLiveServerTestCase):
    def test_tamil_audio(self):
        with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
            page = browser.new_page()
            page.on('pageerror',lambda e: print(ascii(str(e))))
            page.on('console', lambda m: print(ascii(m.text[:200])) if m.type=='error' else None)
            page.add_init_script("""if (!localStorage.getItem('language')) localStorage.setItem('language','ta');
                const english = [{lang:'en-IN',name:'English'}];
                speechSynthesis.getVoices = () => english;
                window.played = [];
                const start = AudioBufferSourceNode.prototype.start;
                AudioBufferSourceNode.prototype.start = function(...args) {
                    const samples = this.buffer.getChannelData(0);
                    played.push([this.buffer.duration, samples.reduce((a,x)=>Math.max(a,Math.abs(x)),0)]);
                    return start.apply(this,args);
                };""")
            page.goto(os.getenv('CHECK_SITE',self.live_server_url),wait_until='domcontentloaded')
            for code in ('hi', 'te', 'ta'):
                page.evaluate('played.length=0')
                page.locator('[aria-controls="language-modal"]').click()
                page.locator('#language-select').select_option(code)
                page.locator('#language-modal .close-btn').click()
                page.wait_for_function('played.length > 0',timeout=15000)
                self.assertTrue(page.evaluate('played.at(-1)[1] > 0.01'))
                page.reload(wait_until='domcontentloaded')
                self.assertEqual(page.locator('html').get_attribute('lang'),code)
                page.evaluate('played.length=0')
            page.locator('button[onclick*="deposit"]').first.click()
            page.wait_for_function('played.length > 0',timeout=15000)
            count = page.evaluate('played.length')
            page.locator('#account-number').fill('026001000034228')
            page.wait_for_function('played.length > '+str(count))
            result = page.evaluate('played')
            print(result)
            for duration, peak in result:
                self.assertGreater(duration, 0.4)
                self.assertGreater(peak, 0.01)

            page.evaluate("challanApp.updateAccessibility('voice', false)")
            self.assertFalse(page.evaluate("voiceSystem.isSpeaking"))
            page.evaluate("challanApp.changeLanguage('en')")
            self.assertEqual(page.evaluate("voiceSystem.currentLanguage"), 'en-IN')


