# Final-year submission checklist

## Rehearse the demo

Double-click `Start-Local-Website.cmd`, enter the laptop PostgreSQL password for `challan_app`, and leave the window running. The launcher connects to `bank_challan`, applies migrations and creates any missing sample accounts. Open [localhost:8000](http://127.0.0.1:8000/). The main demo runs on the laptop. Voice recognition may need a supported browser, microphone permission or internet access.

| Seeded account | Name | Initial demo balance |
|---|---|---:|
| `900000000001` | Demo Savings | ₹45,500.00 |
| `900000000002` | Demo Current | ₹1,25,000.50 |
| `900000000003` | Demo Low Balance | ₹50.00 |

Seeding again leaves existing balances intact. The initial figures apply to a fresh local database.

1. Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/) and select **Deposit**.
2. Enter `900000000001` and verify the account name and confirmation field. Use the **Text** amount option to enter `500`. Continue to confirmation and verify that ₹500 appears.
3. Confirm the details and generate a challan. Verify its preview and copy the challan reference. Open **Print / Save as PDF** and use **Save as PDF** if your browser offers it.
4. Open **Transaction History** from the receipt and verify the new row's time, type, amount and reference. The page refreshes every three seconds. Return to the home page, enter the reference in **Find Saved Challan**, and verify that the original receipt reopens. These are read-only views. To verify directly in PostgreSQL, open the [pgAdmin query](PGADMIN_TRANSACTION_HISTORY.sql) in the Query Tool for `bank_challan` and run it with F5.
5. Demonstrate the error case by choosing **Withdrawal** for `900000000003` and entering ₹500. Verify that the app rejects it without generating a challan.
6. If time permits, show the large-text or high-contrast setting and the automated test summaries.

## Prepare the submission files

- Fill in the student, guide, department and academic-year details in the [report draft](FINAL_YEAR_REPORT.md).
- Confirm your college's report template, required certificates or declarations, deadline, file naming and upload instructions. Apply those rules to the draft.
- Attach the supplied screenshots in `dist/Bank-Challan-Evidence/`, including saved-receipt lookup and transaction history, or capture new ones with the [automated browser rehearsal](../README.md#automated-checks). Use synthetic data only.
- Save the report in the format your college requires and prepare a short presentation if required. Cover the problem, architecture, workflow, test evidence and limitations.
- If a source ZIP is required, include the source, migration, docs and test files. Exclude virtual environments, local databases, logs, environment files and credentials. Check that a fresh extraction can follow the README.
- Record the final commit or submission version, local startup commands, demo accounts and the optional Render URL in your notes.

## Viva preparation

Be ready to explain:

- Why this is Python full-stack even though the browser code uses JavaScript.
- How the URL route, Django view, model and API response connect when a user generates a challan.
- What Django's database transaction protects if an operation fails and why the withdrawal should leave no record when the balance is insufficient.
- How the laptop demo uses PostgreSQL for persistence, with SQLite used for the isolated automated tests.
- The difference between Django tests, JavaScript regression tests, HTTP smoke tests and manual browser verification.
- Which features are working in the prototype and which would need further engineering before real banking use.

## After the prototype

For a bank-facing pilot, plan staff sign-in and branch permissions, dedicated scanner hardware, duplicate-request protection, reconciliation, backups and a security review. Actual money movement depends on an approved bank integration. These are product milestones beyond the local academic demonstration.
