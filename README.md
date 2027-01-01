# Car Parts Inventory Ledger

A full-stack TypeScript system for a car parts shop: point-of-sale with barcode lookup, stock control, purchasing, customer and supplier ledgers, expenses, daily cash closing, reports and printable invoices (A4 and 58/80 mm thermal, Bengali or English).

![Business overview](./screenshots/01-business-overview.jpg)

**Stack:** React 19 · TypeScript · Vite · Tailwind CSS 4 · tRPC 11 · Express 5 · Drizzle ORM · MySQL 8 · Vitest

## Try it

Run it locally (below) or deploy your own copy. With `DEMO_LOGIN=true`, the sign-in page shows **Explore the read-only demo**: a visitor account that can open every screen while the server refuses every change. Sample data is loaded on first start.

## What it does

| Area | What works |
|---|---|
| Sales / POS | Cart with product search and barcode scan, walk-in customer by name and phone (reuses a profile with the same phone), discount, VAT inclusive/exclusive, partial payment, due posted to the customer ledger |
| Stock | Live stock per product, low/out-of-stock alerts, adjustments with a reason, full movement history |
| Purchasing | Supplier bills, received stock, supplier payable, purchase returns |
| Returns and cancels | Partial returns per line; an invoice can't be returned twice; cancelling reverses stock and the customer's due |
| Money | Payment accounts (cash, bank, mobile, card), expenses, cash book, daily closing with counted-cash variance |
| Reports | Sales, purchases, expenses, profit, stock, ledgers, due aging; date filters; print/PDF and Excel export |
| Staff | Owner, manager, sales, storekeeper and accountant roles; the owner adds and turns off accounts |
| Reminders | Due-reminder templates and history. Messages are copied and sent by hand: no SMS/WhatsApp provider is connected |

## Engineering notes

- **Stock can't go negative.** Each sale takes stock with one conditional `UPDATE ... WHERE stockQty >= qty` inside a transaction. A test fires three sales for the last unit at once; exactly one succeeds.
- **Roles are checked on the server,** in tRPC middleware, not only by hiding menu items. The demo account is refused in the same base procedure every route uses.
- **Auth:** scrypt password hashes, signed JWT in an HttpOnly SameSite=Lax cookie, users reloaded on every request (a turned-off account is out at once), same response time for unknown email and wrong password, sign-in rate limit.
- **Hardening:** Helmet with a strict Content Security Policy, 200 kB body limit, server errors never send SQL or stack traces to the browser, spreadsheet export neutralises formula injection.
- **Migrations** live in `drizzle/` and run automatically on start.
- **Interface:** light and dark mode (follows the system setting, with a switch in the header), page and chart animations, skeleton loaders while data loads, and a bottom navigation bar on phones. Animations turn off when the device asks for reduced motion, and printed invoices always stay light.
- **Tests:** 42 unit tests for tax, ledger, aging, closing and print contracts, plus 10 API tests that run against a real MySQL (`pnpm test:db`): sign-in, staff accounts, demo read-only, racing sales, duplicate lines, invoice numbers, returns and cancels.

## Screens

| | |
|---|---|
| ![Sales](./screenshots/02-sales-invoice-pos.jpg) | ![Inventory](./screenshots/05-inventory-control.jpg) |
| ![Customer due](./screenshots/08-customer-due-aging.jpg) | ![Daily closing](./screenshots/09-daily-closing-reconciliation.jpg) |
| ![Reports](./screenshots/11-reports-analytics.jpg) | ![Settings](./screenshots/12-shop-settings-branding.jpg) |
| ![Dark mode](./screenshots/14-overview-dark.jpg) | ![Phone, dark mode](./screenshots/15-mobile-overview-dark.jpg) |

![Overview animation](./screenshots/overview-animation.gif)

More in [`screenshots/`](./screenshots), including the sign-in page and the phone layout in light mode. They were captured from the running app with headless Chromium, logged in as the demo account.

## Architecture

```mermaid
flowchart LR
    User[Owner or staff] --> UI[React + Tailwind]
    UI --> TRPC[tRPC client]
    TRPC --> Router[tRPC routers]
    Router --> Auth[Session cookie + role checks]
    Router --> Rules[Business rules: tax, payments, stock, ledger, aging]
    Rules --> Drizzle[Drizzle ORM]
    Drizzle --> DB[(MySQL 8)]
    UI --> Print[Invoice / receipt print]
    UI --> Export[Excel export]
```

```text
client/       React screens, layout, print templates
server/       tRPC routers, auth, business rules, tests (server/integration = MySQL tests)
shared/       Types, labels, calculation contracts, barcode and export helpers
drizzle/      Schema and SQL migrations
docs/         Architecture, database, operations and reminder notes
```

### Data model

```mermaid
erDiagram
    USERS ||--o{ SALES : creates
    CUSTOMERS ||--o{ SALES : receives
    SUPPLIERS ||--o{ PURCHASES : provides
    SALES ||--|{ SALE_ITEMS : contains
    PURCHASES ||--|{ PURCHASE_ITEMS : contains
    PRODUCTS ||--o{ SALE_ITEMS : sold_as
    PRODUCTS ||--o{ PURCHASE_ITEMS : received_as
    PRODUCTS ||--o{ STOCK_TRANSACTIONS : moves
    SALES ||--o{ PAYMENTS : collects
    PURCHASES ||--o{ PAYMENTS : pays
    ACCOUNTS ||--o{ PAYMENTS : receives
    CUSTOMERS ||--o{ LEDGER_ENTRIES : owns
    SUPPLIERS ||--o{ LEDGER_ENTRIES : owns
    SALES ||--o{ LEDGER_ENTRIES : references
    PURCHASES ||--o{ LEDGER_ENTRIES : references
    EXPENSES }o--|| ACCOUNTS : paid_from
    DAILY_CLOSINGS ||--o{ DAILY_CLOSING_LINES : reconciles
    ACCOUNTS ||--o{ DAILY_CLOSING_LINES : grouped_by

    USERS { bigint id string role }
    PRODUCTS { bigint id string sku string barcode decimal sellingPrice int stockQty }
    CUSTOMERS { bigint id string name string phone decimal openingBalance }
    SUPPLIERS { bigint id string name string phone decimal openingBalance }
    SALES { bigint id string invoiceNo bigint customerId decimal total decimal due }
    SALE_ITEMS { bigint id bigint saleId bigint productId int quantity decimal unitPrice }
    PURCHASES { bigint id string billNo bigint supplierId decimal total decimal due }
    PURCHASE_ITEMS { bigint id bigint purchaseId bigint productId int quantity decimal unitCost }
    PAYMENTS { bigint id string referenceType bigint referenceId bigint accountId decimal amount }
    LEDGER_ENTRIES { bigint id string partyType bigint partyId string entryType decimal debit decimal credit }
    STOCK_TRANSACTIONS { bigint id bigint productId string type int quantity string reason }
    EXPENSES { bigint id string category decimal amount bigint accountId }
    ACCOUNTS { bigint id string name string type decimal openingBalance }
    DAILY_CLOSINGS { bigint id date closingDate decimal countedAmount decimal variance }
    DAILY_CLOSING_LINES { bigint id bigint closingId bigint accountId decimal expectedAmount decimal countedAmount }
```

## Run locally

Needs Node 20.19+ and MySQL 8 (for example `docker run -d -p 3306:3306 -e MYSQL_ROOT_PASSWORD=root -e MYSQL_DATABASE=carparts mysql:8.4`).

```bash
cp .env.example .env      # set DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
pnpm install
pnpm dev                  # http://localhost:3000
```

The owner account is created from `ADMIN_EMAIL` / `ADMIN_PASSWORD` on start. There is no default password. Sign in, then add staff under **Shop settings → Staff accounts**.

```bash
pnpm check      # TypeScript
pnpm test       # unit tests
TEST_DATABASE_URL="mysql://root:root@127.0.0.1:3306/carparts_test?allowPublicKeyRetrieval=true" pnpm test:db
pnpm build && pnpm start
```

`pnpm test:db` drops and recreates the database it is given, so point it at a test database only.

## Deploy for free

1. Create a free MySQL database, for example **TiDB Cloud Serverless** (MySQL-compatible). Copy its connection string and add `?ssl={"rejectUnauthorized":true}` at the end.
2. On **Render**, choose *New → Blueprint* and pick this repository. `render.yaml` creates one free web service.
3. Fill in `DATABASE_URL`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` (12+ characters). `JWT_SECRET` is generated for you.
4. Keep `DEMO_LOGIN=true` only while the database holds sample data. Turn it off before entering a real shop's data.

Render's free service sleeps after 15 minutes without visits, so the first request after that takes about a minute.

## Environment variables

| Name | Purpose |
|---|---|
| `DATABASE_URL` | MySQL connection string |
| `JWT_SECRET` | Signs session cookies (32+ characters in production) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Owner account created on start |
| `RESET_ADMIN_PASSWORD` | `true` once, to replace the owner's password with `ADMIN_PASSWORD` |
| `DEMO_LOGIN` | `true` shows the read-only demo button and loads sample data into an empty database |
| `TRUST_PROXY` | `true` behind Render or another proxy, so rate limits see real client IPs |

## Author

Built by **Nazmus Sakib** · [GitHub](https://github.com/Nazmussakib247) · [LinkedIn](https://www.linkedin.com/in/nazmussakib247/)

## License

Licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE). Personal, learning, research and other noncommercial use is free. Commercial use needs written permission from Nazmus Sakib.
