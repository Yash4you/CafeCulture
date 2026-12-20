# Architecture

```mermaid
flowchart LR
    QR[Table QR] --> Guest[Guest React PWA]
    Staff[Admin / Kitchen / Waiter React] --> API
    Guest --> API[Express REST API]
    Guest <-->|Authenticated rooms| WS[Socket.IO]
    Staff <-->|Authenticated rooms| WS
    API -->|Committed changes| WS
    API -->|Mongoose| DB[(MongoDB)]
    API -->|Orders, payments, refunds| RP[Razorpay]
    RP -->|Signed raw webhook| API
    Guest -->|Hosted checkout| RP
    API --> Cloud[Cloudinary]
    API --> Docs[QR and PDFKit]
    WS --> Push[Optional Web Push]
```

The browser has one Zustand snapshot per session and local editing state. Axios sends the appropriate cookie. Every socket invalidation reads fresh REST state. This permits state recovery after reconnects and fallback polling during socket outages. Timers recalculate display times, expire abandoned reservations, and reconcile gateway records. Kitchen and delivery transitions require explicit authorized actions.

## Database

```mermaid
erDiagram
    Cafe ||--o{ User : employs
    User ||--|| Staff : authorizes
    Staff ||--o{ ActivityLog : acts
    Cafe ||--o{ Table : seats
    Table ||--o{ TableSession : opens
    TableSession ||--o{ CustomerSession : admits
    CustomerSession ||--o| Cart : edits
    CustomerSession ||--o{ ServiceRequest : creates
    CustomerSession ||--o{ Order : owns
    CustomerSession ||--o{ Notification : subscribes
    Staff ||--o{ Notification : subscribes
    Cafe ||--o{ Category : defines
    Category ||--o{ MenuItem : groups
    MenuItem ||--o{ AddOn : embeds
    MenuItem ||--o{ OrderItem : snapshots
    Cafe ||--o{ Coupon : offers
    Coupon o|--o{ Order : discounts
    Order ||--|{ OrderItem : embeds
    Order ||--|{ OrderStatusHistory : embeds
    Order ||--|| Payment : funds
    Order ||--o| Refund : returns
    Order ||--o| Invoice : documents
    Order ||--o| Review : receives
```

All root models other than Cafe carry a branch reference. BRANCH selects one slug on the server. Change routing and partition rooms by café before serving multiple branches on one process. Tables have random 256-bit identifiers. Visit generations invalidate prior guest access after closure or token rotation. Guests on one table have distinct signed sessions, carts and order rooms. Closing a table also ends access to its receipts. Download them first.

Add-ons, size charges, purchased lines, status and ledger histories are embedded subdocuments. The order snapshots item name, category, customization, unit price, tax rate, totals, café details and table number. Coupon code is historical. A payment record tracks a gateway order across attempts. Invoice and refund are unique by order. Checkout keys are unique within a guest. Reviews are limited to one per delivered order. Staff do not receive card details.

## Local demo and production consistency

The development launcher connects to an ordinary MongoDB service or starts an installed local mongod. It initializes the local demo branch before Vite starts. MongoDB topology is detected via the hello command. With a standalone server, the demo queues multi-step writes in a single API process. This prevents concurrent callbacks and status changes from interleaving in the process. A crash can still interrupt a multi-document update. Use only sample data in this mode.

The transaction guarantees below apply to a replica set or Atlas. Real payments and production startup require a deployment with transaction support.

1. The quote discards client amounts. Checkout recomputes totals and checks the displayed total before reserving coupon capacity and inserting order and payment together. Percentages round once to the nearest paise. Tax applies after discounts and before voluntary tips.
2. The gateway request runs outside MongoDB transactions. Only the winning gateway ID can be returned for payment. An interrupted gateway request can leave an unused remote order. Retry the same checkout key to recover. Pending reservations expire after 20 minutes.
3. The callback verifies HMAC over the stored gateway order ID and returned payment ID, then fetches gateway state. Webhooks authenticate the exact bytes before parsing. Both paths check order ID, currency, amount and capture. A transaction creates a unique invoice and transitions to paid once. Late or unavailable captures enter refund handling.
4. Preparation and serving use role gates, transactional state checks and Mongoose optimistic concurrency. Rejected or cancelled eligible orders stop fulfilment. The processor requests a full refund with an order-scoped idempotency key. Pending records are reconciled periodically and by admin action. Watch failed provider refunds and escalate them in the gateway console.
5. Overview counts paid and subsequently cancelled purchases by payment day in IST. Revenue counts orders still paid, including tips and tax. Category charts use line sales before coupon and tax. Customer counts represent guest sessions. Sample histories are for demonstration.
