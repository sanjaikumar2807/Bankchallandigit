# Bank Challan Filling Machine

Final-year project report draft

- **Student name and register number:** [Fill in]
- **Programme and department:** [Fill in]
- **College or university:** [Fill in]
- **Project guide:** [Fill in]
- **Academic year:** [Fill in]

## Abstract

Preparing a paper bank challan requires customers to copy account details and enter the transaction amount by hand. This project implements a browser-based kiosk prototype that guides users through deposit and withdrawal forms. It lets a user look up a synthetic account, enter the amount, verify the details on a confirmation screen, and view a printable challan. Django implements the server-side validation and data persistence. HTML, CSS and JavaScript provide the front end, with SQLite for the local demonstration. The prototype demonstrates the workflow and error handling using synthetic data.

## Problem and objectives

- Reduce opportunities for entry errors by validating required fields and asking the user to review the transaction before submission.
- Give users a choice of keypad or text entry, with optional browser-based voice assistance.
- Generate a challan reference linked to the transaction so the application can look it up later.
- Demonstrate correct handling of invalid inputs, insufficient demo balances and failed server responses.

## Design and implementation

The system uses a Django-served interface and JSON API. Django models and migrations define the database. The browser uses the same service for the interface and API. For the local demo, both run on a single machine with SQLite.

```mermaid
flowchart LR
    U[User enters and reviews details] --> UI[Django template and JavaScript]
    UI --> API[Django URL routing and views]
    API --> ORM[Django models and ORM]
    ORM --> DB[(SQLite demo database)]
    API --> R[Challan reference and receipt preview]
    R --> P[Browser print dialog]
```

| Module | Responsibility |
|---|---|
| Account lookup | Validates account number format and retrieves matching synthetic account information. Manual reference lookup can retrieve an account or challan. |
| Transaction form | Selects deposit or withdrawal, captures the amount, and displays the transaction details before confirmation. |
| Challan creation | Validates the request and saves the transaction, simulated account balance change, and generated challan in a database transaction. If balance is insufficient, the withdrawal is rejected. |
| Receipt and printing | Displays server-generated receipt data and opens the browser print dialog. |
| Accessibility controls | Provides settings such as larger text, high contrast, reduced motion and voice guidance. Speech recognition availability depends on the browser. |
| Administration and diagnostics | Django admin exposes model records to authorized staff users. The application includes system status and log records for troubleshooting. |

### Core data model

```mermaid
erDiagram
    ACCOUNT ||--o{ TRANSACTION : has
    TRANSACTION ||--o| CHALLAN : produces
    ACCOUNT {
        string account_number UK
        string account_holder_name
        string account_type
        decimal balance
    }
    TRANSACTION {
        uuid id PK
        string transaction_id UK
        string transaction_type
        decimal amount
        string status
    }
    CHALLAN {
        string challan_number UK
        string barcode_number UK
        datetime generated_at
    }
```

An account can have multiple transactions. Each challan belongs to one transaction. A transaction may have no challan yet, and the database permits at most one challan per transaction. The barcode field stores a lookup reference in this demo. Session and system log models are auxiliary records.

### Main workflow

1. The user chooses **Deposit** or **Withdrawal**.
2. The user enters the account details. A matching demo account can populate fields automatically.
3. The user enters an amount and checks the summary.
4. Once confirmed, the browser submits a POST request to `/api/challan/create/`.
5. On success, Django returns the challan reference and transaction information. The UI shows the preview and print option. On rejection, it shows feedback and leaves the user on the confirmation step.

## Testing and results

The project includes Django tests for server-side behavior, Node.js regression tests for JavaScript behavior, HTTP smoke tests, and an optional Chrome rehearsal against a temporary SQLite database. Run the exact submission revision using the commands in the [README](../README.md).

| Test | Method | Expected behaviour |
|---|---|---|
| Enter a text amount | JavaScript regression and browser demo | A numeric amount is carried through to confirmation. |
| Deposit into an existing demo account | Django tests and browser demo | The simulated balance increases and the generated challan has a reference. |
| Attempt a withdrawal above the balance | Django tests and browser demo | The request is rejected without saving a withdrawal or challan. |
| Start a new transaction | JavaScript regression and browser demo | The previous receipt state and confirmation checkbox are cleared. |
| Lose connection during challan submission | JavaScript regression | The UI reports that creation could not be verified and shows no receipt for the failed response. |
| Load the app and validate invalid inputs | HTTP smoke tests | The homepage and assets load, the status API responds, and invalid requests are rejected. |
| Open print preview | Browser demo | The browser opens a print dialog for the generated challan. |

Verified locally for the submission draft with Python 3.14.2 and Django 5.2.20:

- Django: 38 tests passed. System checks, migration consistency and static-file collection passed.
- JavaScript: 10 regression tests passed.
- HTTP: 4 smoke tests passed against `http://127.0.0.1:8012/` on a freshly migrated and seeded SQLite database.
- The Chrome rehearsal passed. It checked the ₹500 text-entry deposit, server receipt reference, print control and print layout, manual reference lookup, and rejection of a withdrawal above the balance. The test intercepted the print dialog, so saving a file or printing on paper remains a manual check. Four screenshots show the key screens.

## Limitations and future work

The application is a prototype for synthetic data. It does not connect to a core banking system, authorize real transactions, or depend on a physical barcode scanner or thermal printer. Receipt printing uses the browser's print dialog. Browser support and permissions affect speech recognition, and localization covers selected controls rather than the full interface. Future work could include device integration, full localization, and a formal security review for authenticated access and real-world deployment.

### Moving from a live demo to a bank pilot

For the academic demonstration, a deposit or withdrawal request returns an immediate validation result. A successful request saves the transaction and receipt together, and its reference can be looked up in the same application. A bank pilot would require an authorized connection to the bank's test environment, verified customer and staff roles, persistent database backups, duplicate-request protection, and reconciliation between the bank's confirmed transaction and the receipt. Pilot testing would also cover network interruptions, concurrent requests, printer failures and privacy controls before any real account data is introduced.

## Conclusion

The prototype demonstrates a complete path from browser data entry to validation, storage, and printable challan preview. Its academic contribution is a working integration of the interface, backend, database, and automated checks for a specific form-entry workflow.
