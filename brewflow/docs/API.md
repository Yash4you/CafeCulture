# HTTP and Socket.IO reference

The REST prefix is /api. Use JSON, cookie credentials and the X-BrewFlow header with value 1 on mutations. The webhook uses its own HMAC authentication. Uploads use multipart form data. The frontend sends only the configured API origin. Responses are JSON except downloads. Errors use an error field. Expect 400 on validation, 401 on invalid session, 403 on forbidden access, 404 on missing or unowned records, 409 on conflicts and 429 on throttling.

## Guest and public

| Method and path | Input and result |
| --- | --- |
| GET /health | ready and demo flags |
| POST /scan | token from /menu/table/{token}. Sets an HTTP-only guest cookie for four hours. The demo accepts demo for table 05 |
| GET /state | Café, table number, current menu and ratings, categories, coupons, cart, own requests, own orders and reviewed IDs |
| POST /cart | lines array, empty to clear |
| POST /quote | lines and optional coupon, tip, customer, phone. Returns priced snapshots, subtotal, tax, discount, total and ETA |
| POST /checkout | Quote input plus displayed total and a client UUID key. Returns pending order including gatewayId. Reuse key for retries |
| POST /orders/{id}/preflight | Recheck payment window and availability |
| POST /orders/{id}/pay | razorpay_payment_id and razorpay_signature. In demo only, result is success or failure |
| POST /orders/{id}/reconcile | Fetch payment or refund status from gateway |
| GET /orders/{id}/invoice | Paid PDF receipt. Administrator access uses ?staff=1 |
| POST /orders/{id}/review | food, service, overall and ordered array ratings from 1 to 5 plus comment. Returns 201 |
| POST /requests | type is Call waiter, Water, Cutlery or Tissues |
| POST /push | staff boolean and a browser PushSubscription in subscription |
| POST /webhook | Raw Razorpay JSON and X-Razorpay-Signature. Events payment.captured, payment.failed, order.paid and refund.processed |

Example quote request with an illustrative menu ID. Fetch real IDs from state.

```json
{
  "lines": [{
    "item": "65a000000000000000000001",
    "qty": 1,
    "size": "Medium",
    "spice": "Mild",
    "extras": ["Extra cheese"],
    "note": "No onion"
  }],
  "coupon": "BREW10",
  "tip": 2000
}
```

For the seed Margherita, the resulting subtotal is 34800, discount 3480, tax 1566 and total 34886 paise. A size is required for products with sizes. Omit spice for non-spicy items.

## Staff

| Method and path | Permission and input |
| --- | --- |
| POST /login | email and password. Sets an HTTP-only staff cookie for ten hours. Returns role |
| POST /logout | Revokes staff sign-ins for this account |
| GET /staff | Role-filtered operational state. Admin gets payment ledger, feedback, users, coupons, logs and history. Other roles receive operational tickets without customer name or phone |
| POST /orders/{id}/action | action from the transition matrix below |
| POST /items/{id}/availability | Chef or admin, available boolean |
| POST /items/{id}/archive | Admin only |
| POST /requests/{id} | Waiter or admin, resolves request |
| POST /tables/{id}/{action} | Waiter or admin for open, close, clean. Admin only for activate, deactivate, regenerate |
| GET /tables/{id}/qr/{format} | Admin, png or pdf |
| POST /manage/{kind} | Admin, validated complete object. Supply _id to edit. kinds are items, categories, tables, coupons, settings |
| POST /accounts | Admin. name, email, role, active, password required on creation. Supply _id to edit and omit password to retain it |
| POST /reviews/{id} | Admin, hidden boolean. Hidden reviews are excluded from public ratings |
| POST /upload | Admin, field image as PNG, JPEG or WebP up to 5 MB. Returns a Cloudinary HTTPS URL |

Catalog payloads and defaults are in server/staff.js and client/src/Admin.jsx. Item price, discount, size and extra price, fixed coupon value and minimum are paise. A size price is an increment over the base price. Combo is a list of required category names. Coupon start and end are optional IST times. Equal opening and closing times allow all-day ordering. The currency field is restricted to INR.

### Order actions

| Role | Input | State rules |
| --- | --- | --- |
| Chef | Accepted, Preparing, Almost Ready, Ready to Serve | In sequence from Placed. All lines must be ready before the final step |
| Chef | Dish with line ID in line | Preparing or Almost Ready |
| Chef | ETA with minutes | Prior to Ready to Serve |
| Chef | Notify | Ready to Serve |
| Chef | Rejected with reason | Placed or Accepted |
| Waiter | Served, Completed | In sequence after Ready to Serve |
| Admin | Cancelled with reason | Paid, before delivery |
| Admin | Reconcile or Refund | Refresh pending gateway state or process an outstanding refund |

Admins inherit all operational actions. The gateway controls placement. Customers have no transition endpoint.

### Live transport

Connect to the API origin at /socket.io with credentials. Set auth.staff to true for staff. The server checks cookies, branch, account state or table generation, and selects rooms. There is no client-selected room join. The refresh event may include a short notification message. Fetch GET /state or GET /staff after every refresh, on reconnect and when connectivity returns. Socket.IO reconnects automatically after transport loss. During disconnection the client refreshes by HTTP every six seconds. The API remains authoritative.
