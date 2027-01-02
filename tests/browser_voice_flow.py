"""Exercise the speech queue without making real transactions."""
from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from playwright.sync_api import sync_playwright, expect


class VoiceFlowTests(StaticLiveServerTestCase):
    def test_voice_flow(self):
        with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
            for mobile, lang in [(False, 'en'), (True, 'en'), (True, 'ta'), (True, 'hi'), (True, 'te')]:
                with self.subTest(mobile=mobile, lang=lang):
                    page = browser.new_page(is_mobile=mobile, has_touch=mobile,
                                            viewport={'width': 390 if mobile else 1366, 'height': 850})
                    page.set_default_timeout(7000)
                    page.add_init_script(f"localStorage.setItem('language','{lang}');" + """
                        window.queue = [];
                        class Utterance {constructor(text){this.text=text}}
                        window.SpeechSynthesisUtterance=Utterance;
                        const voices = [
                            {name:'Microsoft Ravi',lang:'en-IN'},
                            {name:'Microsoft Heera',lang:'en-IN'},
                            {name:'Tamil',lang:'ta-IN'}, {name:'Hindi',lang:'hi-IN'}, {name:'Telugu',lang:'te-IN'}
                        ];
                        if (navigator.maxTouchPoints) voices.splice(0,2,{name:'Mobile female',lang:'en-IN'});
                        Object.defineProperty(window,'speechSynthesis',{value:{
                            getVoices:()=>voices, cancel(){},
                            speak(u){queue.push(u);u.onstart()}
                        }});
                    """)
                    page.goto(self.live_server_url, wait_until='domcontentloaded')
                    page.locator('button[onclick*="deposit"]').first.click()
                    page.locator('#account-number').fill('026001000034228')
                    page.locator('[onclick="proceedToAmount()"]').click()
                    page.locator('#cash-details-method-btn').click()
                    page.locator('#denom-500').fill('1')
                    page.locator('#denom-200').fill('1')
                    page.wait_for_function('queue.length>=6')
                    page.locator('[onclick="proceedToConfirmation()"]').click()
                    page.locator('.checkbox-label').click()
                    page.locator('[onclick="generateChallan()"]').click()
                    expect(page.locator('#challan-document')).to_be_visible()
                    page.wait_for_function('queue.length>=8')
                    prompts = page.evaluate('queue.map(u=>[u.lang,u.voice.name,u.text])')
                    self.assertEqual(len(prompts), 8, prompts)
                    name = {'ta':'Tamil','hi':'Hindi','te':'Telugu'}.get(lang, 'Mobile female' if mobile else 'Microsoft Heera')
                    self.assertTrue(all(u[:2]==[lang+'-IN',name] for u in prompts), prompts)
                    self.assertIn('Chandru', prompts[2][2])
                    self.assertIn('700' if lang!='en' else 'seven hundred', prompts[5][2])
                    if lang!='en':
                        script = {'ta':r'[\u0b80-\u0bff]', 'te':r'[\u0c00-\u0c7f]', 'hi':r'[\u0900-\u097f]'}[lang]
                        self.assertRegex(page.locator('#challan-document h2').first.inner_text(), script)
                        for u in prompts:
                            self.assertRegex(u[2], script)
                    else:
                        self.assertIn('generated successfully', prompts[-1][2])
                    page.evaluate('queue[0].onend()')
                    self.assertTrue(page.evaluate('voiceSystem.isSpeaking'))
                    page.evaluate("""challanApp.restartSession();challanApp.selectTransactionType('withdrawal')""")
                    page.locator('#account-number').fill('026001000034228')
                    page.locator('[onclick="proceedToAmount()"]').click()
                    page.evaluate("""queue.length=0;challanApp.addDigit('5');challanApp.addDigit('00');
                        challanApp.updateAccessibility('voice',false);challanApp.updateAccessibility('voice',true)""")
                    page.wait_for_timeout(850)
                    self.assertEqual(page.evaluate('queue.length'),0)
                    page.locator('#keypad-hear-btn').click()
                    self.assertIn('500' if lang!='en' else 'five hundred',page.evaluate('queue.at(-1).text'))
                    if lang == 'en':
                        page.evaluate("challanApp.processVoiceInput(['seven hundred fifty'])")
                        self.assertEqual(page.evaluate('challanApp.transactionData.amount'), 750)
                        self.assertIn('seven hundred fifty', page.evaluate('queue.at(-1).text'))
                        page.evaluate("challanApp.processVoiceInput(['500 1 note and 100 1 note'])")
                        self.assertEqual(page.evaluate('challanApp.transactionData.amount'), 600)
                        self.assertIn('six hundred', page.evaluate('queue.at(-1).text'))
                    page.close()
