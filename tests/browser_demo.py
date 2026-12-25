"""Optional Chromium rehearsal against Django's isolated test database."""

import os
import re
from io import StringIO
from pathlib import Path

from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.core.management import call_command
from django.test import override_settings
from playwright.sync_api import expect, sync_playwright

from challan.models import Challan, Transaction


class SubmissionDemoTests(StaticLiveServerTestCase):
    def test_welcome_audio_plays_on_load_when_autoplay_is_allowed(self):
        with sync_playwright() as playwright, playwright.chromium.launch(
            channel=os.environ.get('DEMO_BROWSER_CHANNEL', 'chrome'),
            args=['--autoplay-policy=no-user-gesture-required'],
        ) as browser:
            page = browser.new_page()
            page.add_init_script("Object.defineProperty(window, 'speechSynthesis', { value: undefined });")
            page.goto(self.live_server_url, wait_until='domcontentloaded')
            self.expect_guidance_playing(page, 'welcome-en')
            expect(page.locator('#welcome-screen')).to_be_visible()

    def test_tamil_guidance_plays_on_tap_and_follows_transaction(self):
        with override_settings(DEBUG=True):
            call_command('seed_demo_data', stdout=StringIO())

        with sync_playwright() as playwright, playwright.chromium.launch(
            channel=os.environ.get('DEMO_BROWSER_CHANNEL', 'chrome'),
            args=['--autoplay-policy=document-user-activation-required'],
        ) as browser:
            page = browser.new_page(viewport={'width': 390, 'height': 844})
            page.add_init_script('''
                localStorage.setItem('language', 'ta');
                Object.defineProperty(window, 'speechSynthesis', { value: undefined });
                window.autoplayWasBlocked = false;
                const play = HTMLMediaElement.prototype.play;
                HTMLMediaElement.prototype.play = function () {
                    return play.call(this).catch((error) => {
                        if (error.name === 'NotAllowedError') window.autoplayWasBlocked = true;
                        throw error;
                    });
                };
            ''')
            page.goto(self.live_server_url, wait_until='domcontentloaded')
            welcome = page.locator('#welcome-voice-button')
            expect(welcome).to_have_text('🔊 வரவேற்பைக் கேளுங்கள்')
            page.wait_for_function('window.autoplayWasBlocked')
            welcome.click()
            self.expect_guidance_playing(page, 'welcome-ta')
            expect(page.locator('#welcome-screen')).to_be_visible()

            page.get_by_role('button', name=re.compile('Withdrawal')).click()
            self.expect_guidance_playing(page, 'withdrawal-ta')
            page.locator('#account-number').fill('900000000001')
            expect(page.locator('#account-holder-name')).to_have_value('Demo Savings')
            page.get_by_role('button', name='Continue to Amount').click()
            self.expect_guidance_playing(page, 'amount-ta')
            page.get_by_role('button', name='₹100', exact=True).click()
            page.get_by_role('button', name='Continue to Confirmation').click()
            self.expect_guidance_playing(page, 'confirm-ta')
            page.locator('.checkbox-label').click()
            with page.expect_response(
                lambda response: response.url.endswith('/api/challan/create/') and response.status == 201,
            ):
                page.get_by_role('button', name='Generate Challan').click()
            self.expect_guidance_playing(page, 'receipt-ta')

            page.get_by_role('button', name=re.compile('New Transaction')).click()
            self.expect_guidance_playing(page, 'welcome-ta')
            page.locator('[aria-controls="accessibility-modal"]').click()
            page.locator('[data-i18n="englishHelp"]').click()
            self.expect_guidance_playing(page, 'help-en')
            expect(page.locator('html')).to_have_attribute('lang', 'ta')
            page.locator('#voice-toggle').uncheck()
            expect(welcome).to_be_hidden()
            self.assertTrue(page.locator('#guidance-audio').evaluate('(player) => player.paused'))
            page.reload(wait_until='domcontentloaded')
            expect(welcome).to_be_hidden()
            expect(page.locator('#guidance-audio')).not_to_have_attribute('src', re.compile('.+'))

    @staticmethod
    def expect_guidance_playing(page, prompt):
        page.wait_for_function(
            """
            (prompt) => {
                const player = document.getElementById('guidance-audio');
                return player.currentSrc && new URL(player.currentSrc).pathname.endsWith('/' + prompt + '.wav') &&
                    player.duration > 0 && player.currentTime > 0.05 && !player.paused;
            }
            """,
            arg=prompt,
            timeout=15000,
        )

    def test_deposit_receipt_lookup_and_insufficient_balance(self):
        with override_settings(DEBUG=True):
            call_command('seed_demo_data', stdout=StringIO())

        with sync_playwright() as playwright:
            with playwright.chromium.launch(
                channel=os.environ.get('DEMO_BROWSER_CHANNEL', 'chrome'),
            ) as browser:
                page = browser.new_page(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce')
                page.add_init_script("""
                    localStorage.setItem('accessibility-voice', 'false');
                    window.printRequested = false;
                    window.print = () => { window.printRequested = true; };
                """)
                page_errors = []
                page.on('pageerror', lambda error: page_errors.append(str(error)))
                page.goto(self.live_server_url, wait_until='domcontentloaded')

                expect(page.locator('.demo-notice')).to_be_visible()
                self.capture(page, '01-home')
                page.get_by_role('button', name=re.compile('Deposit')).click()
                page.locator('#account-number').fill('900000000001')
                expect(page.locator('#account-holder-name')).to_have_value('Demo Savings')
                page.get_by_role('button', name='Continue to Amount').click()
                page.locator('[data-input-method="text"]').click()
                page.locator('#amount-text-input').fill('500')
                page.get_by_role('button', name='Continue to Confirmation').click()
                expect(page.locator('#confirm-amount')).to_have_text('₹500')
                self.capture(page, '02-confirmation')

                page.locator('.checkbox-label').click()
                with page.expect_response(
                    lambda response: response.url.endswith('/api/challan/create/') and response.status == 201,
                ) as created:
                    page.get_by_role('button', name='Generate Challan').click()
                challan_number = created.value.json()['data']['challan_number']
                expect(page.locator('#challan-document')).to_be_visible()
                expect(page.locator('#challan-document')).to_contain_text(challan_number)
                self.capture(page, '03-receipt')
                page.get_by_role('button', name='Print / Save as PDF').click()
                self.assertTrue(page.evaluate('window.printRequested'))
                page.emulate_media(media='print')
                expect(page.locator('#challan-document')).to_be_visible()
                expect(page.locator('.print-actions')).to_be_hidden()
                page.emulate_media(media='screen')

                page.get_by_role('button', name=re.compile('New Transaction')).click()
                page.locator('.saved-challan-details > summary').click()
                page.get_by_label('Saved challan number').fill(challan_number)
                page.get_by_role('button', name='Find Saved Challan').click()
                expect(page.locator('#challan-document')).to_be_visible()
                expect(page.locator('#challan-document')).to_contain_text(challan_number)
                self.capture(page, '05-saved-receipt-lookup')

                page.get_by_role('button', name=re.compile('New Transaction')).click()
                page.get_by_role('button', name=re.compile('Withdrawal')).click()
                page.locator('#manual-barcode-input').fill(challan_number)
                page.get_by_role('button', name='Look up').click()
                expect(page.locator('#account-number')).to_have_value('900000000001')
                expect(page.locator('#account-holder-name')).to_have_value('Demo Savings')
                page.locator('#account-number').fill('900000000003')
                expect(page.locator('#account-holder-name')).to_have_value('Demo Low Balance')
                page.get_by_role('button', name='Continue to Amount').click()
                page.get_by_role('button', name='₹500', exact=True).click()
                page.get_by_role('button', name='Continue to Confirmation').click()
                expect(page.locator('#confirm-type')).to_have_text('Withdrawal')
                expect(page.locator('#confirm-checkbox')).not_to_be_checked()
                page.locator('.checkbox-label').click()
                page.get_by_role('button', name='Generate Challan').click()
                expect(page.get_by_text('Insufficient balance', exact=True)).to_be_visible()
                expect(page.locator('#challan-document')).to_be_hidden()
                self.capture(page, '04-insufficient-balance')

                self.assertEqual(page_errors, [])

        self.assertEqual(Transaction.objects.count(), 1)
        self.assertEqual(Challan.objects.get().challan_number, challan_number)

    def test_scan_decodes_saved_receipt_and_releases_camera(self):
        with override_settings(DEBUG=True):
            call_command('seed_demo_data', stdout=StringIO())

        with sync_playwright() as playwright:
            with playwright.chromium.launch(
                channel=os.environ.get('DEMO_BROWSER_CHANNEL', 'chrome'),
            ) as browser:
                page = browser.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
                page.add_init_script("""
                    localStorage.setItem('accessibility-voice', 'false');
                    const frame = document.createElement('canvas');
                    frame.width = 640;
                    frame.height = 480;
                    const context = frame.getContext('2d');
                    const tracks = [];
                    let receipt = null;

                    function renderFrame() {
                        context.fillStyle = '#fff';
                        context.fillRect(0, 0, frame.width, frame.height);
                        if (receipt) context.drawImage(receipt, 160, 80, 320, 320);
                    }

                    window.scannerTest = {
                        tracks,
                        async setReceipt(svg) {
                            const image = new Image();
                            const source = new XMLSerializer().serializeToString(svg);
                            image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source);
                            await image.decode();
                            receipt = image;
                        },
                    };
                    navigator.mediaDevices.getUserMedia = async () => {
                        renderFrame();
                        const stream = frame.captureStream(12);
                        tracks.push(...stream.getVideoTracks());
                        return stream;
                    };
                    setInterval(renderFrame, 80);
                """)
                page.goto(self.live_server_url, wait_until='domcontentloaded')
                response = page.request.post(f'{self.live_server_url}/api/challan/create/', data={
                    'account_number': '900000000001',
                    'account_holder_name': 'Demo Savings',
                    'transaction_type': 'deposit',
                    'amount': '25.00',
                })
                self.assertEqual(response.status, 201)
                receipt = response.json()['data']

                page.locator('.saved-challan-details > summary').click()
                page.get_by_label('Saved challan number').fill(receipt['challan_number'])
                page.get_by_role('button', name='Find Saved Challan').click()
                receipt_qr = page.locator('#challan-document .receipt-qr svg')
                expect(receipt_qr).to_be_visible()
                receipt_qr.evaluate('(svg) => window.scannerTest.setReceipt(svg)')

                page.get_by_role('button', name=re.compile('New Transaction')).click()
                page.get_by_role('button', name=re.compile('Withdrawal')).click()
                account_screen = page.locator('#account-screen')
                scanner = account_screen.locator('#scanner-section')
                expect(scanner).to_be_hidden()
                scan = account_screen.get_by_role('button', name='Scan', exact=True)
                capture = scanner.get_by_role('button', name='Capture', exact=True)
                scanner_status = scanner.locator('#scanner-status')

                scan.click()
                expect(scanner).to_be_visible()
                expect(scanner_status).to_contain_text('press Capture')
                expect(capture).to_be_enabled()
                scanner.get_by_role('button', name='Cancel', exact=True).click()
                expect(scanner).to_be_hidden()
                page.wait_for_function("window.scannerTest.tracks[0]?.readyState === 'ended'")

                scan.click()
                expect(scanner_status).to_contain_text('press Capture')
                account_screen.get_by_role('button', name=re.compile('Back')).click()
                expect(scanner).to_be_hidden()
                page.wait_for_function("window.scannerTest.tracks[1]?.readyState === 'ended'")

                page.get_by_role('button', name=re.compile('Withdrawal')).click()
                scan.click()
                expect(scanner_status).to_contain_text('press Capture')
                barcode = receipt['barcode_number']
                with page.expect_response(
                    lambda response: response.url.endswith(f'/api/challan/scan/{barcode}/')
                    and response.status == 200,
                ):
                    capture.click()
                expect(scanner).to_be_hidden()
                expect(page.locator('#account-number')).to_have_value('900000000001')
                expect(page.locator('#confirm-account-number')).to_have_value('900000000001')
                expect(page.locator('#account-holder-name')).to_have_value('Demo Savings')
                page.wait_for_function("window.scannerTest.tracks[2]?.readyState === 'ended'")

                page.get_by_role('button', name='Continue to Amount').click()
                page.get_by_role('button', name='₹100', exact=True).click()
                page.get_by_role('button', name='Continue to Confirmation').click()
                expect(page.locator('#confirm-type')).to_have_text('Withdrawal')

        self.assertEqual(Transaction.objects.count(), 1)
        self.assertEqual(Challan.objects.count(), 1)

    @override_settings(LOCAL_TRANSACTION_HISTORY=True)
    def test_local_history_refreshes_after_saved_deposit_and_withdrawal(self):
        with sync_playwright() as playwright:
            with playwright.chromium.launch(
                channel=os.environ.get('DEMO_BROWSER_CHANNEL', 'chrome'),
            ) as browser:
                page = browser.new_page(viewport={'width': 1440, 'height': 1000})
                page.goto(f'{self.live_server_url}/local/transactions/')
                expect(page.get_by_role('heading', name='Transaction History')).to_be_visible()
                expect(page.get_by_text('No saved challans yet.', exact=False)).to_be_visible()
                page.evaluate('window.historyTestMarker = true')

                create_url = f'{self.live_server_url}/api/challan/create/'
                account = {'account_number': '900000000010', 'account_holder_name': 'History Demo'}
                saved = []
                for kind, amount in (('Deposit', '25.00'), ('Withdrawal', '10.00')):
                    response = page.request.post(create_url, data={
                        **account, 'transaction_type': kind.lower(), 'amount': amount,
                    })
                    self.assertEqual(response.status, 201)
                    saved.append((kind, amount, response.json()['data']))

                rejected = page.request.post(create_url, data={
                    **account, 'transaction_type': 'withdrawal', 'amount': '16.00',
                })
                self.assertEqual(rejected.status, 400)
                self.assertEqual(rejected.json()['error'], 'Insufficient balance')

                rows = page.locator('[data-history-row]')
                expect(rows).to_have_count(2, timeout=8000)
                self.assertTrue(page.evaluate('window.historyTestMarker'))
                for index, (kind, amount, data) in enumerate(reversed(saved)):
                    row = rows.nth(index)
                    expect(row.locator('time')).to_have_text(re.compile(r'\d{2}:\d{2}:\d{2}'))
                    for detail in (kind, f'₹{amount}', 'Completed', data['challan_number'], data['transaction_id']):
                        expect(row.get_by_role('cell', name=detail, exact=True)).to_be_visible()
                self.capture(page, '06-transaction-history')

        self.assertEqual(Transaction.objects.count(), 2)
        self.assertEqual(Challan.objects.count(), 2)

    @staticmethod
    def capture(page, name):
        output_dir = os.environ.get('DEMO_SCREENSHOTS_DIR')
        if output_dir:
            directory = Path(output_dir)
            directory.mkdir(parents=True, exist_ok=True)
            page.evaluate('window.scrollTo(0, 0)')
            page.screenshot(path=directory / f'{name}.png', full_page=True, animations='disabled')
