# Final-year submission checklist

## Rehearse the demo

Run the local app and seed the demo accounts using the [README](../README.md). Keep it running on your presentation laptop so the main demo can run without relying on Render. Use the published demo link only if the college requests one. Voice recognition may need a supported browser, microphone permission or internet access.

| Seeded account | Name | Initial demo balance |
|---|---|---:|
| `900000000001` | Demo Savings | ₹45,500.00 |
| `900000000002` | Demo Current | ₹1,25,000.50 |
| `900000000003` | Demo Low Balance | ₹50.00 |

Seeding again leaves existing balances intact. The initial figures apply to a fresh local database.

1. Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/) and select **Deposit**.
2. Enter `900000000001` and verify the account name and confirmation field. Use the **Text** amount option to enter `500`. Continue to confirmation and verify that ₹500 appears.
3. Confirm the details and generate a challan. Verify its preview and copy the challan reference. Open **Print / Save as PDF** and use **Save as PDF** if your browser offers it.
4. Start a new transaction. Use the manual lookup option and search for the generated reference or the first demo account.
5. Demonstrate the error case by choosing **Withdrawal** for `900000000003` and entering ₹500. Verify that the app rejects it without generating a challan.
6. If time permits, show the large-text or high-contrast setting and the automated test summaries.

## Prepare the submission files

- Fill in the student, guide, department and academic-year details in the [report draft](FINAL_YEAR_REPORT.md).
- Confirm your college's report template, required certificates or declarations, deadline, file naming and upload instructions. Apply those rules to the draft.
- Attach the supplied homepage, amount confirmation, receipt and insufficient-balance screenshots in `dist/Bank-Challan-Evidence/`, or capture new ones with the [automated browser rehearsal](../README.md#automated-checks). Use synthetic data only.
- Save the report in the format your college requires and prepare a short presentation if required. Cover the problem, architecture, workflow, test evidence and limitations.
- If a source ZIP is required, include the source, migration, docs and test files. Exclude virtual environments, local databases, logs, environment files and credentials. Check that a fresh extraction can follow the README.
- Record the final commit or submission version, local startup commands, demo accounts and the optional Render URL in your notes.

## Viva preparation

Be ready to explain:

- Why this is Python full-stack even though the browser code uses JavaScript.
- How the URL route, Django view, model and API response connect when a user generates a challan.
- What Django's database transaction protects if an operation fails and why the withdrawal should leave no record when the balance is insufficient.
- Why the local demo uses SQLite and how a hosted deployment could use PostgreSQL through `DATABASE_URL`.
- The difference between Django tests, JavaScript regression tests, HTTP smoke tests and manual browser verification.
- Which features are working in the prototype and which would need further engineering before real banking use.
