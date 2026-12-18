# BrewFlow implementation plan

- Phase 1 — Toolchain and persistence. Use one Node project, Vite client, Express server and a persistent local MongoDB replica set for development. Define branch-scoped models and indexes, embedded snapshots and validated prices. Seed only explicit demo databases.
- Phase 2 — Identity and menu. Issue separate guest and staff cookies. Bind guests to a table generation and staff to a current account. Implement QR issuance, availability, modifiers, server quotes, cart restoration and service calls.
- Phase 3 — Settlement and fulfilment. Reserve limited coupons transactionally. Implement idempotent checkout, signature and capture checks, reconciliation, refunds and immutable invoice data. Enforce transitions with conditional writes. Broadcast authenticated invalidations. Verify guest ownership on every read.
- Phase 4 — Customer experience. Design a branded responsive menu with local photography, discovery and filters, customization, checkout, progress, receipts and reviews. Add install metadata and notifications.
- Phase 5 — Operations. Build kitchen board, waiter queue, table controls and admin modules including configuration, reports, catalog, staff and audit. Derive metrics from persisted orders.
- Phase 6 — Verification. Exercise API security, payments and concurrency. Run multi-context Chromium tests, validate the production bundle and check small screens. Document endpoints, deployment, trust boundaries and unverified external requirements. Package source excluding secrets and runtime data.

## Layout

    brewflow/
      client/src/       React views, shared state and styles
      client/public/    install assets and menu photographs
      server/           database, seed, APIs, payments and documents
      tests/            API and browser workflows
      docs/             design, operations and API reference
      README.md
      .gitignore
