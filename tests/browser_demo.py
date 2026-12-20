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
