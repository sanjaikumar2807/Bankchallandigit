"""One-way local copy of committed challan records into a dedicated MySQL schema."""

from getpass import getpass
from itertools import islice
from threading import Thread
from time import sleep

from django.apps import apps
from django.core.management import call_command
from django.db import connections, transaction


def configure_mysql(databases):
    import MySQLdb

    user = input('Local MySQL username [challan_mirror_app]: ').strip() or 'challan_mirror_app'
    password = getpass('Local MySQL password: ')
    name = 'bank_challan_mirror'
    db = MySQLdb.connect(host='127.0.0.1', port=3306, user=user, password=password)
    try:
        with db.cursor() as cursor:
            cursor.execute('CREATE DATABASE IF NOT EXISTS bank_challan_mirror '
                           'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin')
            cursor.execute('SHOW TABLES FROM bank_challan_mirror')
            tables = {row[0] for row in cursor.fetchall()}
            if tables and '_challan_copy_v1' not in tables:
                raise RuntimeError('Refusing to overwrite an existing MySQL database.')
            cursor.execute('CREATE TABLE IF NOT EXISTS bank_challan_mirror._challan_copy_v1 '
                           '(id INT PRIMARY KEY)')
    finally:
        db.close()
    databases['mirror'] = {
        'ENGINE': 'django.db.backends.mysql', 'NAME': name,
        'HOST': '127.0.0.1', 'PORT': '3306', 'USER': user, 'PASSWORD': password,
        'OPTIONS': {'charset': 'utf8mb4', 'connect_timeout': 5},
    }


def copy_records():
    counts = {}
    # Parent rows must exist before transactions and challans.
    with transaction.atomic(), transaction.atomic(using='mirror'):
        if connections['default'].vendor == 'postgresql':
            with connections['default'].cursor() as cursor:
                cursor.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
        for name in ('Account', 'Transaction', 'Challan', 'Session', 'SystemLog',
                     'PrinterStatus', 'Configuration'):
            model = apps.get_model('challan', name)
            table = model._meta.db_table
            counts[table] = 0
            fields = [f.attname for f in model._meta.concrete_fields]
            source = model.objects.using('default').order_by('pk').iterator(chunk_size=500)
            while batch := list(islice(source, 500)):
                counts[table] += len(batch)
                changed = {}
                existing = model.objects.using('mirror').in_bulk([row.pk for row in batch])
                for row in batch:
                    old = existing.get(row.pk)
                    if old is None or any(getattr(old, f) != getattr(row, f) for f in fields):
                        # Preserve generated IDs, timestamps and the original challan content.
                        row.save_base(raw=True, using='mirror', force_insert=old is None,
                                      force_update=old is not None)
                        changed[row.pk] = row
                if changed:
                    saved = model.objects.using('mirror').in_bulk(list(changed))
                    for pk, row in changed.items():
                        if pk not in saved or any(getattr(saved[pk], f) != getattr(row, f)
                                                  for f in fields):
                            raise RuntimeError(f'MySQL verification failed for {table}')
    return counts


def run_copy():
    failed = False
    while True:
        sleep(10)
        try:
            copy_records()
            if failed:
                print('MySQL copy recovered.', flush=True)
                failed = False
        except Exception as exc:
            failed = True
            print(f'MySQL copy failed ({type(exc).__name__}). Retrying in 10 seconds.',
                  flush=True)
        finally:
            connections.close_all()


def start_copy():
    call_command('migrate', 'challan', database='mirror', interactive=False)
    counts = copy_records()
    for table, count in counts.items():
        print(f'{table}: {count} PostgreSQL rows verified in MySQL')
    print('Initial MySQL copy complete. Checking for changes every 10 seconds.')
    Thread(target=run_copy, daemon=True).start()
