import os
from unittest import TestCase
from unittest.mock import MagicMock, patch
from urllib.parse import unquote, urlsplit

from start_local_postgres import configured_local_database_url, local_database_url, verify_database


class LocalPostgresLauncherTests(TestCase):
    def test_database_url_is_loopback_and_encodes_the_password(self):
        password = 'test @:/#% password'
        url = urlsplit(local_database_url(password))

        self.assertEqual(url.scheme, 'postgresql')
        self.assertEqual(url.hostname, '127.0.0.1')
        self.assertEqual(url.port, 5432)
        self.assertEqual(url.path, '/bank_challan')
        self.assertEqual(url.username, 'challan_app')
        self.assertEqual(unquote(url.password), password)

    def test_launcher_refuses_sqlite_instead_of_serving_it(self):
        connection = MagicMock(vendor='sqlite')

        with self.assertRaisesRegex(
            RuntimeError, 'requires the local PostgreSQL database',
        ):
            verify_database(connection)
        connection.cursor.assert_not_called()

    def test_launcher_reuses_only_the_exact_local_connection(self):
        local_url = local_database_url('demo password')
        with patch.dict(os.environ, {'DATABASE_URL': local_url}):
            self.assertEqual(configured_local_database_url(), local_url)

        for wrong_url in (
            'sqlite:///db.sqlite3',
            local_url.replace('127.0.0.1', 'remote.example'),
            local_url.replace('bank_challan', 'other_db'),
            local_url + '?host=remote.example',
        ):
            with self.subTest(wrong_url=wrong_url), patch.dict(os.environ, {'DATABASE_URL': wrong_url}):
                self.assertIsNone(configured_local_database_url())

    def test_launcher_checks_database_and_user(self):
        connection = MagicMock(vendor='postgresql')
        cursor = connection.cursor.return_value.__enter__.return_value
        cursor.fetchone.return_value = ('wrong_db', 'challan_app')

        with self.assertRaisesRegex(RuntimeError, 'wrong database or database user'):
            verify_database(connection)

        cursor.fetchone.return_value = ('bank_challan', 'challan_app')
        verify_database(connection)
