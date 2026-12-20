"""Read-only and validation-only smoke tests for the deployed website."""

import json
import os
import re
import unittest
from urllib.error import HTTPError
from urllib.parse import urljoin
from urllib.request import Request, urlopen


BASE_URL = os.environ.get(
    "LIVE_BASE_URL", "https://bankchallandigit.onrender.com/"
).rstrip("/") + "/"


def request(path, *, method="GET", payload=None):
    body = None if payload is None else json.dumps(payload).encode("utf-8")
    req = Request(
        urljoin(BASE_URL, path.lstrip("/")),
        data=body,
        method=method,
        headers={"Content-Type": "application/json"} if body else {},
    )
    try:
        with urlopen(req, timeout=45) as response:
            return response.status, response.read(), response.headers
    except HTTPError as error:
        try:
            return error.code, error.read(), error.headers
        finally:
            error.close()


class LiveWebsiteSmokeTests(unittest.TestCase):
    def test_home_page_and_frontend_asset_load(self):
        status, body, _ = request("/")
        self.assertEqual(status, 200)
        self.assertIn(b"Bank Challan", body)

        static_paths = set(
            match.decode("utf-8")
            for match in re.findall(rb'(?:src|href)="(/static/[^"]+)"', body)
        )
        self.assertTrue(static_paths, "The home page did not reference static assets.")
        for static_path in static_paths:
            with self.subTest(static_path=static_path):
                asset_status, _, _ = request(static_path)
                self.assertEqual(asset_status, 200)

        status, body, _ = request("/static/js/app.js")
        self.assertEqual(status, 200)
        self.assertTrue(
            b"this.updateAmountDisplay(this.transactionData.amount, false);" in body,
            "The deployed frontend is missing the decimal text-amount fix.",
        )

    def test_system_status_is_healthy(self):
        status, body, _ = request("/api/system/status/")
        self.assertEqual(status, 200)
        response = json.loads(body)
        self.assertTrue(response["success"])
        self.assertTrue(response["data"]["database_status"])

    def test_invalid_account_is_rejected_without_writing_data(self):
        status, body, _ = request(
            "/api/transaction/validate/?account_number=123"
        )
        self.assertEqual(status, 400)
        self.assertFalse(json.loads(body)["success"])

    def test_invalid_transaction_is_rejected_without_writing_data(self):
        status, body, _ = request(
            "/api/transaction/create/",
            method="POST",
            payload={
                "transaction_type": "deposit",
                "account_number": "999999999999",
                "account_holder_name": "Automation Smoke Test",
                "amount": "-1",
            },
        )
        self.assertEqual(status, 400)
        self.assertFalse(json.loads(body)["success"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
