#!/usr/bin/env python3
"""Creates a Hive test account with a few accounts, categories and transactions, then prints its login.

    python3 tools/qa-test-user.py                      # QA
    python3 tools/qa-test-user.py --app http://localhost:3000 --api http://localhost:3001/api

Standard library only. The data is invented.
"""
import argparse
import json
import secrets
import urllib.request
from datetime import date
from http.cookiejar import CookieJar

parser = argparse.ArgumentParser()
parser.add_argument("--app", default="https://frontend-qa-qa-0794.up.railway.app")
parser.add_argument("--api", default="https://backend-qa-qa-69c3.up.railway.app/api")
parser.add_argument("--email", default=f"test-{secrets.token_hex(3)}@hive.example")
args = parser.parse_args()

password = f"hive-test-{secrets.token_hex(4)}"
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))


def call(url, method="GET", body=None, token=None):
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None)
    req.add_header("Content-Type", "application/json")
    req.add_header("Origin", args.app)
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    with opener.open(req) as res:
        text = res.read().decode()
        return json.loads(text) if text else None


call(f"{args.app}/api/auth/sign-up/email", "POST", {"email": args.email, "password": password, "name": "Test User"})
token = call(f"{args.app}/api/auth/token")["accessToken"]
api = lambda path, method="GET", body=None: call(f"{args.api}{path}", method, body, token)

api("/me", "PATCH", {"acceptTerms": "2026-10-09", "currency": "CHF", "onboarded": True})
main = api("/accounts", "POST", {"name": "Everyday account", "type": "checking"})
savings = api("/accounts", "POST", {"name": "Savings", "type": "savings"})
cats = {n: api("/categories", "POST", {"name": n})["id"] for n in ["Salary", "Rent", "Groceries", "Dining out", "Transport", "Savings"]}

y, m = date.today().year, date.today().month
d = lambda day: f"{y}-{m:02d}-{day:02d}"
rows = [
    ("INCOME", 6400, d(1), "Salary", "Salary", None, main),
    ("SPENDING", 1850, d(1), "Rent", "Rent", main, None),
    ("SPENDING", 84.30, d(3), "Migros", "Groceries", main, None),
    ("SPENDING", 18.50, d(4), "Lunch with Sara", "Dining out", main, None),
    ("SPENDING", 85, d(5), "Monthly travel pass", "Transport", main, None),
    ("SPENDING", 62.15, d(8), "Coop", "Groceries", main, None),
    ("SPENDING", 47.80, d(10), "Pizza night", "Dining out", main, None),
    ("TRANSFER", 800, d(12), "To savings", "Savings", main, savings),
]
api("/transactions/import", "POST", {"transactions": [
    {"type": t, "amount": a, "date": day, "description": desc, "categoryId": cats[c], "status": "PAID",
     **({"fromAccountId": f["id"]} if f else {}), **({"toAccountId": to["id"]} if to else {}),
     **({"toCategoryId": cats[c]} if t == "TRANSFER" else {})}
    for t, a, day, desc, c, f, to in rows
]})

print(f"\nTest account ready ({len(rows)} transactions this month)\n  App:      {args.app}/login\n  E-mail:   {args.email}\n  Password: {password}\n")
