from datetime import timedelta

from django.test import TestCase, TransactionTestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from .models import Account, Challan, Transaction


HISTORY_ROUTES = ('local_transaction_history', 'local_transaction_history_rows')
LOCAL_HOST = 'localhost:8000'


@override_settings(LOCAL_TRANSACTION_HISTORY=True)
class LocalTransactionHistoryAccessTests(TestCase):
    @override_settings(LOCAL_TRANSACTION_HISTORY=False)
    def test_history_is_hidden_when_disabled(self):
        home = self.client.get(reverse('home'), HTTP_HOST=LOCAL_HOST)
        self.assertFalse(home.context['show_local_transaction_history'])
        for route in HISTORY_ROUTES:
            with self.subTest(route=route):
                self.assertEqual(self.client.get(reverse(route), HTTP_HOST=LOCAL_HOST).status_code, 404)

    def test_forwarded_loopback_does_not_enable_remote_requests(self):
        remote = {'HTTP_HOST': LOCAL_HOST, 'REMOTE_ADDR': '192.0.2.1', 'HTTP_X_FORWARDED_FOR': '127.0.0.1'}
        home = self.client.get(reverse('home'), **remote)
        self.assertFalse(home.context['show_local_transaction_history'])
        for route in HISTORY_ROUTES:
            with self.subTest(route=route):
                self.assertEqual(self.client.get(reverse(route), **remote).status_code, 404)

    @override_settings(ALLOWED_HOSTS=['*'])
    def test_loopback_requests_still_require_a_local_host(self):
        host = {'HTTP_HOST': 'public.example'}
        home = self.client.get(reverse('home'), **host)
        self.assertFalse(home.context['show_local_transaction_history'])
        for route in HISTORY_ROUTES:
            with self.subTest(route=route):
                self.assertEqual(self.client.get(reverse(route), **host).status_code, 404)

    def test_loopback_only_responses_are_read_only_uncached_and_excluded_from_cors(self):
        for address, host in (('127.0.0.1', LOCAL_HOST), ('::1', '[::1]:8000')):
            with self.subTest(address=address, host=host):
                local = {'REMOTE_ADDR': address, 'HTTP_HOST': host}
                home = self.client.get(reverse('home'), **local)
                self.assertTrue(home.context['show_local_transaction_history'])
                for route in HISTORY_ROUTES:
                    url = reverse(route)
                    response = self.client.get(url, HTTP_ORIGIN='https://other.example', **local)
                    self.assertEqual(response.status_code, 200)
                    self.assertIn('no-store', response.headers['Cache-Control'])
                    self.assertNotIn('Access-Control-Allow-Origin', response.headers)
                    self.assertEqual(self.client.post(url, **local).status_code, 405)

    def test_latest_fifty_completed_challans_are_listed(self):
        account = Account.objects.create(account_number='990000000001', account_holder_name='History Test', account_type='savings')
        transactions = Transaction.objects.bulk_create([
            Transaction(
                transaction_id=f'TXN-HISTORY-{index:02}',
                account=account,
                transaction_type='deposit',
                status='completed',
                amount='10.00',
            )
            for index in range(52)
        ])
        Challan.objects.bulk_create([
            Challan(
                transaction=transaction,
                challan_number=f'CH-HISTORY-{index:02}',
                barcode_number=f'CH-HISTORY-{index:02}',
            )
            for index, transaction in enumerate(transactions)
        ])
        response = self.client.get(reverse('local_transaction_history'), HTTP_HOST=LOCAL_HOST)
        listed = list(response.context['transactions'])
        self.assertEqual(len(listed), 50)
        self.assertEqual(listed[0].transaction_id, 'TXN-HISTORY-51')
        self.assertEqual(listed[-1].transaction_id, 'TXN-HISTORY-02')


@override_settings(LOCAL_TRANSACTION_HISTORY=True)
class LocalTransactionHistoryPersistenceTests(TransactionTestCase):
    def test_successful_deposit_and_withdrawal_appear_on_next_request(self):
        data = {'account_number': '990000000002', 'account_holder_name': 'History Test'}
        create_url = reverse('create_challan_api')
        deposit = self.client.post(
            create_url,
            {**data, 'transaction_type': 'deposit', 'amount': '100.00'},
            content_type='application/json',
        )
        self.assertEqual(deposit.status_code, 201)
        deposit_record = deposit.json()['data']
        first_history = self.client.get(reverse('local_transaction_history_rows'), HTTP_HOST=LOCAL_HOST)
        self.assertContains(first_history, deposit_record['challan_number'])
        Transaction.objects.filter(transaction_id=deposit_record['transaction_id']).update(
            created_at=timezone.now() - timedelta(seconds=1),
        )

        withdrawal = self.client.post(
            create_url,
            {**data, 'transaction_type': 'withdrawal', 'amount': '30.00'},
            content_type='application/json',
        )
        self.assertEqual(withdrawal.status_code, 201)
        withdrawal_record = withdrawal.json()['data']
        rejected = self.client.post(
            create_url,
            {**data, 'transaction_type': 'withdrawal', 'amount': '200.00'},
            content_type='application/json',
        )
        self.assertEqual(rejected.status_code, 400)

        history = self.client.get(reverse('local_transaction_history_rows'), HTTP_HOST=LOCAL_HOST)
        self.assertContains(history, withdrawal_record['challan_number'])
        self.assertContains(history, deposit_record['challan_number'])
        self.assertContains(history, '100.00')
        self.assertContains(history, '30.00')
        self.assertEqual(
            list(history.context['transactions'].values_list('transaction_type', flat=True)),
            ['withdrawal', 'deposit'],
        )
        self.assertEqual(Transaction.objects.count(), 2)
        self.assertEqual(Challan.objects.count(), 2)
