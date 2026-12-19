from decimal import Decimal

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from challan.models import Account


DEMO_ACCOUNTS = (
    ('900000000001', 'Demo Savings', 'savings', Decimal('45500.00')),
    ('900000000002', 'Demo Current', 'current', Decimal('125000.50')),
    ('900000000003', 'Demo Low Balance', 'savings', Decimal('50.00')),
)


class Command(BaseCommand):
    help = 'Create the synthetic accounts for the local SQLite project demo.'

    def handle(self, *args, **options):
        if not settings.DEBUG or connection.vendor != 'sqlite':
            raise CommandError('Demo seeding requires DEBUG=True and a local SQLite database.')

        created_count = 0
        with transaction.atomic():
            for number, name, account_type, balance in DEMO_ACCOUNTS:
                _, created = Account.objects.get_or_create(
                    account_number=number,
                    defaults={
                        'account_holder_name': name,
                        'account_type': account_type,
                        'balance': balance,
                    },
                )
                created_count += created

        self.stdout.write(self.style.SUCCESS(
            f'Demo accounts ready ({created_count} created, {len(DEMO_ACCOUNTS) - created_count} kept).'
        ))
