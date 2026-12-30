# Bank Challan Filling Machine

A Python full-stack academic prototype for preparing deposit and withdrawal challans. The kiosk-style interface helps users enter account and amount details, review them, and generate a printable challan. The project uses synthetic accounts and balances. It does not connect to a bank or move real money.

- [Final-year report draft](docs/FINAL_YEAR_REPORT.md)
- [Submission and demo checklist](docs/SUBMISSION_CHECKLIST.md)

## Run locally

### Windows prototype with PostgreSQL

With PostgreSQL running on the laptop, install the Python requirements once from the project directory:

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Double-click `Start-Local-Website.cmd`. Enter the password for the `challan_app` database user if prompted. The launcher verifies `bank_challan` at `127.0.0.1:5432`, applies pending migrations, and creates missing sample accounts. Existing accounts and balances are preserved. Open [the prototype](http://127.0.0.1:8000/) and keep the launcher window open while using it. The password is kept out of project files.

Choose **Transaction History** on the home page or receipt to see the latest saved time, type, amount, status and references. An open history page checks for new records every three seconds. **Find Saved Challan** reopens a particular receipt. In pgAdmin, use the [history query](docs/PGADMIN_TRANSACTION_HISTORY.sql) in the Query Tool for `bank_challan` and rerun it with F5 to refresh. The history page is available only through the laptop launcher on loopback.

### SQLite development and automated testing

Use Python 3.11 or newer. For the SQLite version, leave `DATABASE_URL` unset. From Windows PowerShell:

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py seed_demo_data
.\.venv\Scripts\python.exe manage.py runserver
```

Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/). SQLite is the default database and needs no separate server. Use synthetic data for both database setups.

On macOS or Linux, create a virtual environment with `python3 -m venv .venv` and use `.venv/bin/python` in the commands above.

## Structure

| Path | Role |
|---|---|
| `manage.py` | Django command-line entry point for setup, running and testing |
| `bank_challan/` | Project settings, URL routing and WSGI/ASGI entry points |
| `challan/` | Models, migrations, API views, admin and backend tests |
| `templates/index.html` | Django-served kiosk interface |
| `static/` | CSS, JavaScript and assets used by the Django page |
| `tests/` | JavaScript regression tests and HTTP smoke tests |
| `render.yaml`, `build.sh` | Render build and Gunicorn start configuration |

The browser sends JSON requests to Django, which validates the input and uses the ORM to write the transaction and challan. The browser builds a receipt preview from the API response. The root `index.html`, `css/`, `js/`, and `assets/` are from a separate standalone frontend. Use the Django-served page for the submission.

## Automated checks

Run these from a separate terminal without `DATABASE_URL`, so automated database tests use isolated SQLite. Activate the virtual environment or substitute its Python executable from the setup commands. Use a current Node.js version for the JavaScript tests.

```powershell
python manage.py check
python manage.py test challan
node --test 'tests/*.test.js'
```

To run smoke tests against the local server while it is running:

```powershell
$env:LIVE_BASE_URL = 'http://127.0.0.1:8000/'
python -m unittest discover -s tests -p live_smoke.py -v
```

The smoke suite checks the homepage, static assets, API health and invalid-input handling. It does not create valid transactions. The default base URL is the [Render demo](https://bankchallandigit.onrender.com/). Use the local instance to generate demo challans. Render uses Gunicorn and can be configured with a persistent database through `DATABASE_URL`.

For the optional full-browser rehearsal, install Playwright in the virtual environment and use an installed Google Chrome. Django starts a temporary local server and seeds an isolated test database.

```powershell
python -m pip install playwright
$env:DEMO_SCREENSHOTS_DIR = 'dist/Bank-Challan-Evidence'
python manage.py test tests.browser_demo
```

## Demo scope

- Deposits and withdrawals against synthetic balances, with a confirmation screen and a server-generated challan reference.
- Scan a saved challan's QR code or a sample account barcode from the account screen. The manual lookup field is available without camera access.
- The language selector switches the interface, messages, receipt and transaction history between English and Tamil. The browser remembers the choice. Keypad and text entry are available, and voice input depends on browser support and microphone permission.
- Browser printing. Where available, choose **Save as PDF** in the print dialog. Dedicated banking hardware and real bank integration are outside the prototype scope.

## Local PostgreSQL and MySQL copy

Run Start-Dual-Database.cmd from the project folder. Enter the local PostgreSQL
password, then the MySQL username and password when prompted. Use a MySQL
account with permission to create and manage bank_challan_mirror on
127.0.0.1 port 3306. Reserve this schema for this project's copy only.
The original Start-Local-Website.cmd continues to use PostgreSQL alone.

The dual launcher runs the usual local migrations and demo seeding, then
copies all seven challan models before serving the website. Check for
"Initial MySQL copy complete" and refresh the schema in MySQL Workbench.
Compare SELECT COUNT(*) FROM transactions in both databases.

PostgreSQL handles all application reads and writes. While the dual launcher
runs, a worker scans the source again 10 seconds after each pass and retries
failed passes. This is intended for small local datasets. Inserts and updates
are asynchronous. Deleted records remain in MySQL, so reusing a unique value
from a deleted row can block a sync. Do not edit the copy manually. Django
auth and admin tables are excluded. Protect both databases as sensitive data.

For first-time setup open Setup-Challan-MySQL.sql in Workbench as the local
administrator. Execute the full file once. Save the generated password from
the result grid privately for challan_mirror_app. Never share the result grid.
Start-Dual-Database.cmd uses this MySQL account by default. Compare the seven
startup counts with Check-Challan-MySQL.sql in Workbench. The counts can be
higher in MySQL for retained rows or if data changed since startup.

## Local passbook scanner

On Windows, store the barcode directory outside the repository at
`%LOCALAPPDATA%\BankChallan\passbooks.local.json`. Use a JSON object mapping
each full barcode to a display name, for example
`{"IOB012345678901234": "Demo Customer"}`. Use synthetic records for demos.
The directory is local to each laptop and is excluded from source control.

Open the Django site on 127.0.0.1. Scan with a USB keyboard-mode reader on
the welcome or account screen, or select Scan Passbook and Capture on the
account screen. A matching IOB code displays the 15-digit account number
and name for 20 seconds. This lookup does not authenticate a customer or
enable transactions for 15-digit accounts. Manual transactions still use
the existing 12-digit format.
