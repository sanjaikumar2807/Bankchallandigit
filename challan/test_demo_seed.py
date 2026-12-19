from decimal import Decimal
from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings

from challan.models import Account, Challan, Transaction


class SeedDemoDataTests(TestCase):
    @override_settings(DEBUG=True)
    def test_seed_is_repeatable_and_preserves_existing_demo_balances(self):
        output = StringIO()
        call_command('seed_demo_data', stdout=output)
        account = Account.objects.get(account_number='900000000001')
        self.assertEqual(account.balance, Decimal('45500.00'))
        self.assertEqual(
            Account.objects.get(account_number='900000000003').balance,
            Decimal('50.00'),
        )

        account.balance += Decimal('500.00')
        account.save(update_fields=['balance'])
        call_command('seed_demo_data', stdout=output)

        self.assertEqual(Account.objects.count(), 3)
        account.refresh_from_db()
        self.assertEqual(account.balance, Decimal('46000.00'))
        self.assertFalse(get_user_model().objects.exists())
        self.assertFalse(Transaction.objects.exists())
        self.assertFalse(Challan.objects.exists())

    @override_settings(DEBUG=False)
    def test_seed_is_disabled_with_debug_off(self):
        with self.assertRaisesMessage(CommandError, 'requires DEBUG=True'):
            call_command('seed_demo_data')
        self.assertFalse(Account.objects.exists())
