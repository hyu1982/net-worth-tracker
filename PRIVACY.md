# Privacy Policy — Net Worth Tracker

**Effective date:** [DATE]
**Operated by:** [YOUR NAME], an individual ("the operator", "we")
**Contact:** [YOUR CONTACT EMAIL]
**Application:** https://hyudemo.from-fl.com

## What this application is

Net Worth Tracker is a self-hosted, personal finance application. It lets a
user connect their own bank and brokerage accounts through Plaid Link and see
their net worth, accounts, transactions, investments, and related financial
information in one place. It is a personal project, provided for the personal
and household use of its users.

## Information we collect

1. **Account information you provide** — when you register, we store your
   email address and a securely hashed password (bcrypt). We do not ask for
   your banking credentials; Plaid Link handles institution login directly
   with Plaid, and we never see your bank username or password.
2. **Financial data you connect** — when you link an account through Plaid
   Link, we receive and store read-only account information associated with
   it: account names, types, balances, transactions, and (for investment
   accounts) holdings and positions. This data flows from your financial
   institution through Plaid to this application.
3. **Financial data you enter manually** — manual accounts, holdings,
   precious-metals and crypto entries, ledger books, real-estate estimates,
   and other assets that you type in yourself.
4. **What we do NOT collect** — no analytics, no telemetry, no advertising
   identifiers, no cookies for tracking, no third-party trackers. This
   application contains no embedded analytics or tracking scripts of any
   kind.

## How your information is used

Exclusively to provide the application's functionality to you: displaying
your accounts, balances, transactions, holdings, and net-worth history, and
computing the reports and charts you see. Your data is never sold, rented,
shared with third parties for marketing, or used for any purpose beyond
operating the application for you.

## Where your information is stored

This is a self-hosted application. The data you connect or enter is stored in
a PostgreSQL database **on the operator's own infrastructure** (the server
running this application). It is not stored on any third-party server
operated by us. Transport is encrypted (HTTPS) via the server's TLS
configuration.

## Plaid's role

Plaid, Inc. is the technology service that connects this application to
financial institutions. When you link an account, Plaid transmits the
associated account data to this application. Plaid's handling of your
information in that capacity is governed by Plaid's own privacy policy
(https://plaid.com/legal/), which we encourage you to read. This policy
covers this application only. The connection is **read-only**: this
application can retrieve account information but can never initiate a
transfer, payment, or any movement of money.

## Data retention and deletion

Your data remains in the database until you remove it. You can disconnect a
linked institution at any time (which removes its accounts and associated
transactions), delete individual manual entries, or request complete deletion
of your account and all associated data by contacting the operator at the
address above.

## Security

Access to the application requires authentication (JSON Web Token sessions),
with optional two-factor authentication (TOTP) available per account. The
database is not exposed to the public internet; the application is served
over HTTPS. As with any self-hosted service, no system can be promised
perfectly secure — use it accordingly.

## Children's privacy

This application is not directed to children under 13 and is not intended
for use by children.

## Changes to this policy

We may update this policy from time to time; the effective date above will
reflect the latest revision. Continued use of the application after changes
constitutes acceptance of the revised policy.

## A note on scope

This is a personal project operated by an individual for personal and
household financial tracking. It is not a financial services company, and it
does not provide financial, investment, tax, or legal advice.