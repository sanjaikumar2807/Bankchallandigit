from decimal import Decimal
from io import StringIO
from types import SimpleNamespace
from unittest.mock import patch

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
        for options in ({}, {'local_postgres': True}):
            with self.subTest(options=options):
                with self.assertRaisesMessage(CommandError, 'requires DEBUG=True'):
                    call_command('seed_demo_data', **options)
        self.assertFalse(Account.objects.exists())

    @override_settings(DEBUG=True)
    def test_postgres_seed_refuses_non_laptop_connections_before_opening_a_cursor(self):
        overrides = {
            'HOST': 'db.example.test',
            'PORT': '5433',
            'NAME': 'different_database',
            'USER': 'different_user',
        }
        for setting, wrong_value in overrides.items():
            with self.subTest(setting=setting):
                config = self.laptop_postgres_config()
                config[setting] = wrong_value
                simulated_connection = SimpleNamespace(vendor='postgresql', settings_dict=config)
                with patch('challan.management.commands.seed_demo_data.connection', simulated_connection):
                    with self.assertRaisesMessage(CommandError, '127.0.0.1:5432 as challan_app'):
                        call_command('seed_demo_data', local_postgres=True)

        self.assertFalse(Account.objects.exists())

    @override_settings(DEBUG=True)
    def test_postgres_seed_verifies_the_database_and_is_opt_in(self):
        simulated_connection = SimpleNamespace(vendor='postgresql', settings_dict=self.laptop_postgres_config())
        with (
            patch('challan.management.commands.seed_demo_data.connection', simulated_connection),
            patch('challan.management.commands.seed_demo_data.verify_database') as verify,
        ):
            with self.assertRaisesMessage(CommandError, 'Use --local-postgres'):
                call_command('seed_demo_data')
            self.assertFalse(Account.objects.exists())

            verify.side_effect = RuntimeError('Wrong database')
            with self.assertRaisesMessage(CommandError, 'Could not verify the laptop PostgreSQL database'):
                call_command('seed_demo_data', local_postgres=True)
            self.assertFalse(Account.objects.exists())

            verify.reset_mock(side_effect=True)
            call_command('seed_demo_data', local_postgres=True, stdout=StringIO())
            verify.assert_called_once_with(simulated_connection)

        self.assertEqual(Account.objects.count(), 3)

    @staticmethod
    def laptop_postgres_config():
        return {'HOST': '127.0.0.1', 'PORT': '5432', 'NAME': 'bank_challan', 'USER': 'challan_app'}
