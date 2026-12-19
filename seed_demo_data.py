"""Legacy entry point. Prefer `python manage.py seed_demo_data`."""

import os

import django
from django.core.management import call_command


if __name__ == '__main__':
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'bank_challan.settings')
    django.setup()
    call_command('seed_demo_data')
