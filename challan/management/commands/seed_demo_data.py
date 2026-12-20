from decimal import Decimal

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import DatabaseError, connection, transaction

from challan.models import Account
from start_local_postgres import (
    DATABASE_HOST,
    DATABASE_NAME,
    DATABASE_PORT,
    DATABASE_USER,
    verify_database,
)


DEMO_ACCOUNTS = (
    ('900000000001', 'Demo Savings', 'savings', Decimal('45500.00')),
    ('900000000002', 'Demo Current', 'current', Decimal('125000.50')),
    ('900000000003', 'Demo Low Balance', 'savings', Decimal('50.00')),
)


class Command(BaseCommand):
    help = 'Create synthetic accounts for the local project demo.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--local-postgres',
            action='store_true',
            help='Seed the configured laptop PostgreSQL demo database.',
        )

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError('Demo seeding requires DEBUG=True.')
        if options['local_postgres']:
            self.verify_local_postgres()
        elif connection.vendor != 'sqlite':
            raise CommandError('Demo seeding defaults to SQLite. Use --local-postgres for the laptop database.')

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

    def verify_local_postgres(self):
        config = connection.settings_dict
        if (
            connection.vendor != 'postgresql'
            or config.get('HOST') != DATABASE_HOST
            or str(config.get('PORT')) != str(DATABASE_PORT)
            or config.get('NAME') != DATABASE_NAME
            or config.get('USER') != DATABASE_USER
        ):
            raise CommandError('Demo seeding requires PostgreSQL bank_challan at 127.0.0.1:5432 as challan_app.')

        try:
            verify_database(connection)
        except (DatabaseError, RuntimeError):
            raise CommandError('Could not verify the laptop PostgreSQL database. Demo seeding was cancelled.') from None
