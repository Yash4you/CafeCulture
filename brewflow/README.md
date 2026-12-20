# BrewFlow

A QR ordering system for a single café branch. Customers use a browser. The kitchen, floor team and administrator use authenticated dashboards. Prices are integer paise, charged in INR. Business times use Asia/Kolkata.

## Run locally

Install [Node.js 22.19+ or 24 LTS](https://nodejs.org/) and [MongoDB Community Server](https://www.mongodb.com/try/download/community). On Windows, leave **Install MongoD as a Service** enabled in the installer. MongoDB Compass is an optional viewer. The database engine is MongoDB Community Server.

Extract the ZIP to a fresh folder. In VS Code, open the folder containing `package.json`, `client` and `server`. Open a terminal there and run

```sh
npm run dev
```

If PowerShell blocks npm.ps1, use `npm.cmd run dev`. On the first run, npm installs the locked dependencies automatically. This step needs an internet connection. The launcher connects to MongoDB, initializes sample data once, starts the API on port 4000, and starts Vite on port 5173. No .env or manual seed step is needed for this local demo.

Visit **http://localhost:5173** for Table 05. Leave the terminal open. Stop with Ctrl+C. Subsequent launches use the same command. Frontend edits reload automatically. Restart the command after changing backend files.

### Local data and troubleshooting

- The default database is `brewflow_demo` at `127.0.0.1:27017`. If MongoDB is already running, BrewFlow uses it and leaves it running on exit.
- If that port is free and no MONGODB_URI is configured, the launcher looks for the installed mongod binary on PATH or in the usual Windows Program Files directory. It starts a loopback-only MongoDB process using `.data/mongodb` in this project. Keep this folder to retain your data and use the same MongoDB instance on subsequent runs. A separately installed system service has a different data folder.
- If startup reports a missing mongod, install MongoDB Community Server or start the MongoDB service in Windows Services. For a local process error, check `.data/mongod.log`. For an occupied port, close the old BrewFlow terminal before starting another copy.
- If dependencies were only partially installed, run `npm install` and retry. For diagnostics visit http://localhost:4000/api/health and check that ready and demo are true.
- For custom configuration, copy `.env.example` to `.env`. An explicit MONGODB_URI always uses the configured server. Automatic seeding is limited to the local brewflow_demo database in demo mode. For an already running development database, `npm run seed` remains available. Set a long random JWT_SECRET locally to retain cookies across restarts.
- A standalone MongoDB instance supports the local demo. Use a replica set or Atlas for payment gateway testing and production. See [deployment instructions](docs/DEPLOY.md).

### Demo sign-in

Open each role in a separate browser profile or browser context. The staff cookie is shared between tabs in one profile. An administrator can also open all three dashboards. The seed creates these development-only accounts with password **BrewDemo!24**.

| Route | Account | Use |
| --- | --- | --- |
| /admin | admin@brewflow.test | Manage menu, tables, QR codes, staff, settings, coupons, orders, payments, reviews, logs and reports |
| /kitchen | chef@brewflow.test | Accept tickets, prepare, set ETA, mark each dish ready, call floor staff |
| /waiter | waiter@brewflow.test | Answer requests, deliver, complete orders, open and clean tables |
| /menu/table/{token} | Guest | Scan a table code to start a private guest session |

1. In Tables, create a table and download a PNG or printable PDF. Scan it or use the home demo.
2. Choose Margherita Pizza, medium, extra cheese. Add to cart and try BREW10. Proceed to payment. Select demo payment or simulate failure and retry.
3. In Kitchen, accept and start preparing. Mark each dish ready and advance through Almost Ready to Ready to Serve.
4. In Waiter, mark served, then complete the ticket. The guest can download the bill and review the meal. Check Overview, Analytics and Payments in Admin.
5. Close the visit after guests have finished. Mark the table clean. Regenerate the QR if compromised. Enabling assisted sessions in Settings requires a waiter or admin to open the table before a scan.

The seed is additive only for a missing branch, with 20 tables, 12 categories, 52 dishes, five coupons, 48 sample orders and associated reviews. Local generated images illustrate categories and are reused across variations. Replace sample photos, ingredients, allergens, prices and ratings before serving customers. Never expose the demo to public traffic. No money moves in demo mode.

## Tests

Start MongoDB on port 27017 first. If the development launcher manages MongoDB, leave it running and use a second terminal. The tests require a free port 4100 and create a unique test database on loopback. The runner cleans up its own temporary database. A system Chromium at /usr/bin/chromium is used when present. Otherwise install a Playwright browser first.

```sh
npx playwright install chromium
npm test
npm run test:api
npm run e2e
npm audit --omit=dev
```

The full test command builds the app, exercises API and webhook checks, then runs Chromium with independent customer, kitchen, waiter and admin contexts. API and browser commands can also run independently. The gateway contract tests sign local fixtures. Provider test-mode validation still requires an activated account. The browser test verifies recovery after a network interruption, generated QR decoding, cart restoration, failure and retry, tracking, delivery, feedback, invoices and exports.

## References

- [Implementation plan](docs/PLAN.md)
- [Architecture and database diagrams](docs/ARCHITECTURE.md)
- [REST and socket reference](docs/API.md)
- [Deployment, integration tests and readiness checklist](docs/DEPLOY.md)

This project targets one backend process per branch. Production use requires real integrations, an independent security and accounting review, operational monitoring, backups and capacity testing.
