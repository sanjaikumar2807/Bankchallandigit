"""Start the local website using the laptop's PostgreSQL database."""

import os
import sys
from getpass import getpass
from urllib.parse import quote, urlsplit


DATABASE_HOST = '127.0.0.1'
DATABASE_PORT = 5432
DATABASE_NAME = 'bank_challan'
DATABASE_USER = 'challan_app'


def local_database_url(password):
    encoded_password = quote(password, safe='')
    return (
        f'postgresql://{DATABASE_USER}:{encoded_password}'
        f'@{DATABASE_HOST}:{DATABASE_PORT}/{DATABASE_NAME}'
    )


def configured_local_database_url():
    """Reuse a terminal's connection only if it targets the same local database."""
    candidate = os.environ.get('DATABASE_URL', '')
    try:
        url = urlsplit(candidate)
        matches = (
            url.scheme == 'postgresql'
            and url.hostname == DATABASE_HOST
            and url.port == DATABASE_PORT
            and url.path == f'/{DATABASE_NAME}'
            and url.username == DATABASE_USER
            and bool(url.password)
            and not url.query
            and not url.fragment
        )
    except ValueError:
        return None

    return candidate if matches else None


def verify_database(connection):
    if connection.vendor != 'postgresql':
        raise RuntimeError('The website requires the local PostgreSQL database.')

    with connection.cursor() as cursor:
        cursor.execute('SELECT current_database(), current_user')
        database_name, database_user = cursor.fetchone()

    if (database_name, database_user) != (DATABASE_NAME, DATABASE_USER):
        raise RuntimeError('Connected to the wrong database or database user.')


def main():
    database_url = configured_local_database_url()
    import psycopg2

    while True:
        try:
            if database_url is None:
                password = getpass('Enter the PostgreSQL password for challan_app: ')
                if not password:
                    return 1
                database_url = local_database_url(password)
                del password
            psycopg2.connect(database_url, connect_timeout=5).close()
            print('PostgreSQL login successful.')
            break
        except psycopg2.OperationalError as error:
            if 'password authentication failed' not in str(error):
                print('Cannot connect to bank_challan on 127.0.0.1:5432.', file=sys.stderr)
                return 1
            print('PostgreSQL rejected the challan_app password. Try again or press Ctrl+C.')
            database_url = None
        except (EOFError, KeyboardInterrupt):
            print('\nWebsite start cancelled.')
            return 1

    os.environ['DATABASE_URL'] = database_url
    del database_url
    os.environ['DJANGO_SETTINGS_MODULE'] = 'bank_challan.settings'
    os.environ['DEBUG'] = 'True'
    os.environ['ALLOWED_HOSTS'] = 'localhost,127.0.0.1'
    os.environ['CHALLAN_LOCAL_TRANSACTION_HISTORY'] = '1'

    import django
    from django.core.management import call_command
    from django.db import OperationalError, connection

    dual = '--mysql' in sys.argv
    if dual:
        from django.conf import settings
        from mysql_copy import configure_mysql
        configure_mysql(settings.DATABASES)
    django.setup()

    try:
        verify_database(connection)
    except OperationalError:
        print(
            'Could not connect to local PostgreSQL on port 5432. '
            'Check that PostgreSQL is running and the challan_app password is correct.',
            file=sys.stderr,
        )
        return 1
    except RuntimeError as error:
        print(error, file=sys.stderr)
        return 1

    print(f'Connected to local PostgreSQL database {DATABASE_NAME}.')
    call_command('migrate', interactive=False)
    call_command('seed_demo_data', local_postgres=True)
    if dual:
        from mysql_copy import start_copy
        start_copy()
    call_command('runserver', '127.0.0.1:8000', use_reloader=False)
    return 0


if __name__ == '__main__':
    sys.exit(main())
