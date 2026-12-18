# BrewFlow

A QR ordering system for a single café branch. Customers use a browser. The kitchen, floor team and administrator use authenticated dashboards. Prices are integer paise, charged in INR. Business times use Asia/Kolkata.

## Run locally

Use Node 24, npm, Docker with Compose v2, and ports 27017, 4000, 4100 and 5173. From the extracted brewflow directory run

```sh
npm ci
cp .env.example .env
docker compose up -d --wait
npm run seed
npm run dev
```

Keep an existing .env if present. The bundled MongoDB is a loopback-only development replica set with a persistent volume. Transactions require a replica set. An existing MongoDB replica set or Atlas cluster can replace Docker. Use an isolated database named brewflow_demo for the demo. In the prepared Cloud workspace MongoDB may already be running as brewflow-db. Reuse that instance instead of starting a second copy on 27017.

Go to http://localhost:5173 for a Table 05 demo. Without a persistent JWT_SECRET a server restart invalidates sign-ins. Set a random secret locally to retain cookies across restarts. The frontend talks to port 4000 through Vite. To test the built UI from one process, set CLIENT_ORIGIN to http://localhost:4000, unset VITE_API and run `npm run build && npm start`. When testing with another device use a trusted HTTPS origin accessible to that device and regenerate printed links with the correct origin. Localhost on a phone points to the phone.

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

Start the local MongoDB replica set first. The tests require a free port 4100 and create a unique test database on loopback. The runner cleans up its own temporary database. A system Chromium at /usr/bin/chromium is used when present. Otherwise install a Playwright browser first.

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
