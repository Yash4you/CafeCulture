import { z } from 'zod'
import { createHmac, timingSafeEqual } from 'node:crypto'
import Razorpay from 'razorpay'
import {
  Item,
  Coupon,
  Order,
  Invoice,
  Payment,
  Refund,
  Cart,
  Table,
  atomic,
  env,
  demo,
  check,
  time,
} from './db.js'
export const id = z.string().regex(/^[a-f\d]{24}$/)
const text = z.string().trim().max(250).default('')
export const lines = z
  .array(
    z.object({
      item: id,
      qty: z.number().int().min(1).max(30),
      size: text,
      extras: z.array(text).max(12).default([]),
      spice: z.enum(['Mild', 'Medium', 'Hot', '']).default(''),
      note: text,
    }),
  )
  .max(40)
const input = z.object({
  lines,
  coupon: text,
  tip: z.number().int().min(0).max(100000).default(0),
  customer: text,
  phone: z
    .string()
    .regex(/^(\+?\d{8,15})?$/)
    .default(''),
})
const gateway = demo
  ? null
  : new Razorpay({ key_id: env.RAZORPAY_KEY_ID, key_secret: env.RAZORPAY_KEY_SECRET })
const within = (now, a, b) => !a || !b || a === b || (a < b ? now >= a && now < b : now >= a || now < b)
export async function quote(cafe, body) {
  const data = input.parse(body),
    now = time(Date.now())
  check(!cafe.paused && within(now, cafe.open, cafe.close), 'Ordering is currently closed')
  check(data.lines.length, 'Your cart is empty')
  const items = await Item.find({
    cafe,
    _id: { $in: data.lines.map((l) => l.item) },
    available: true,
    archived: { $ne: true },
  }).populate('category')
  const snapshot = data.lines.map((l) => {
    const dish = items.find((m) => m.id === l.item)
    check(dish, 'A dish is no longer available', 409)
    const size = dish.sizes.find((s) => s.name === l.size)
    const extras = dish.extras.filter((s) => l.extras.includes(s.name))
    check(
      (size || (!l.size && !dish.sizes.length)) &&
        extras.length === l.extras.length &&
        (!l.spice || dish.spicy),
      'Options have changed',
    )
    const unit =
      dish.price - dish.discount + (size?.price || 0) + extras.reduce((a, e) => a + e.price, 0)
    return { ...l, name: dish.name, image: dish.image, unit, category: dish.category.name, ready: false }
  })
  const subtotal = snapshot.reduce((a, l) => a + l.unit * l.qty, 0),
    coupon = data.coupon.toUpperCase()
  let discount = 0
  if (coupon) {
    const c = await Coupon.findOne({
      cafe,
      code: coupon,
      active: true,
      expires: { $gt: new Date() },
      minimum: { $lte: subtotal },
      $expr: { $lt: ['$used', '$limit'] },
    })
    check(
      c &&
        within(now, c.start, c.end) &&
        c.combo.every((name) => snapshot.some((s) => s.category === name)),
      'Coupon is unavailable for this cart',
    )
    discount = Math.min(subtotal, c.kind === 'fixed' ? c.value : Math.round((subtotal * c.value) / 100))
  }
  const tax = Math.round(((subtotal - discount) * cafe.tax) / 100),
    total = subtotal - discount + tax + data.tip
  check(total >= 100 && total <= 50000000, 'Order must be ₹1 – ₹5,00,000')
  return {
    ...data,
    lines: snapshot,
    subtotal,
    tax,
    taxRate: cafe.tax,
    discount,
    coupon,
    total,
    eta: Math.max(...items.map((i) => i.minutes)),
  }
}
export async function checkout({ guest, cafe, table, body }) {
  const key = z.string().uuid().parse(body.key)
  const query = { guest: guest._id, key }
  let order = await Order.findOne(query)
  if (!order) {
    try {
      order = await atomic(async () => {
        // Recheck inside the write queue for concurrent retries with one key.
        const previous = await Order.findOne(query)
        if (previous) return previous
        const price = await quote(cafe, body)
        check(body.total === price.total, 'Total changed. Refresh your cart.', 409)
        check(
          await Table.exists({ _id: table.id, active: true, generation: guest.generation }),
          'Table session closed',
          403,
        )
        // Reserve only after validation so a stale quote cannot consume the last use.
        if (price.coupon) {
          const reserved = await Coupon.updateOne(
            { cafe, code: price.coupon, active: true, $expr: { $lt: ['$used', '$limit'] } },
            { $inc: { used: 1 } },
          )
          check(reserved.modifiedCount === 1, 'Coupon is unavailable for this cart', 409)
        }
        const o = await Order.create({
          ...query,
          ...price,
          expiresAt: new Date(Date.now() + 20 * 60000),
          cafe,
          table,
          number: table.number,
          branch: cafe.toObject(),
          status: 'Pending',
          paymentStatus: 'Pending',
          fulfilment: 'Unconfirmed',
          history: [{ status: 'Pending' }],
        })
        await Payment.create({
          order: o,
          cafe,
          amount: o.total,
          status: 'Pending',
          history: [{ status: 'Pending' }],
        })
        return o
      })
    } catch (e) {
      if (e.code !== 11000) throw e
      order = await Order.findOne(query)
      if (!order) throw e
    }
  }
  if (order.status === 'Pending' && !order.gatewayId) {
    // A conditional write chooses the only gateway order ever returned to the client.
    const gatewayId = demo
      ? 'demo_' + order.id
      : (await gateway.orders.create({ amount: order.total, currency: 'INR', receipt: order.id })).id
    await Order.updateOne({ _id: order.id, gatewayId: { $exists: false } }, { $set: { gatewayId } })
    order = await Order.findById(order.id)
    await Payment.updateOne({ order }, { $set: { gatewayId: order.gatewayId } })
  }
  return order
}
export function signed(payload, signature, key) {
  if (!key || typeof signature !== 'string' || !/^[a-f\d]{64}$/.test(signature)) return false
  return timingSafeEqual(
    createHmac('sha256', key).update(payload).digest(),
    Buffer.from(signature, 'hex'),
  )
}
async function ledger(o, status) {
  o.paymentStatus = status
  await Payment.updateOne(
    { order: o },
    { $set: { status, transactionId: o.transactionId }, $push: { history: { status } } },
  )
}
async function release(o) {
  if (o.coupon)
    await Coupon.updateOne({ cafe: o.cafe, code: o.coupon, used: { $gt: 0 } }, { $inc: { used: -1 } })
}
export async function settle(order, payment) {
  check(
    payment.order_id === order.gatewayId &&
      Number(payment.amount) === order.total &&
      payment.currency === 'INR',
    'Payment mismatch',
    409,
  )
  return atomic(async () => {
    const o = await Order.findById(order.id).populate('cafe')
    const expired = o.status === 'Expired'
    if (o.status !== 'Pending' && !(expired && payment.status === 'captured')) {
      o.$locals.replay = true
      return o.depopulate()
    }
    if (payment.status === 'failed') {
      if (o.paymentStatus !== 'Failed') {
        await ledger(o, 'Failed')
        await o.save()
      }
      return o
    }
    check(payment.status === 'captured', 'Payment awaiting capture', 409)
    o.transactionId = payment.id
    o.method = payment.method
    o.paidAt = new Date()
    o.invoiceNumber = o.cafe.invoicePrefix + '-' + o.id.toUpperCase()
    await Invoice.create({ order: o, cafe: o.cafe, number: o.invoiceNumber })
    await ledger(o, 'Paid')
    o.status = 'Placed'
    o.fulfilment = 'Queued'
    o.due = new Date(Date.now() + o.eta * 60000)
    o.history.push({ status: o.status })
    // Preserve a newer cart if the customer has already started the next order.
    await Cart.deleteOne({ guest: o.guest, updatedAt: { $lte: o.createdAt } })
    const stillOpen = await Table.exists({
      _id: o.table,
      active: true,
      generation: (await o.populate('guest')).guest.generation,
    })
    const available = await Item.countDocuments({
      _id: { $in: o.lines.map((l) => l.item) },
      available: true,
      archived: { $ne: true },
    })
    if (
      expired ||
      o.expiresAt <= new Date() ||
      !stillOpen ||
      o.guest.expires <= new Date() ||
      available !== new Set(o.lines.map((l) => String(l.item))).size ||
      o.cafe.paused
    )
      await cancel(o, 'Cancelled', 'Unavailable at capture', 'System', !expired)
    await o.save()
    return o.depopulate()
  })
}
export async function confirm(o, body) {
  if (demo)
    return settle(o, {
      order_id: o.gatewayId,
      amount: o.total,
      currency: 'INR',
      id: 'demo_' + o.id,
      method: 'Demo',
      status: body.result === 'success' ? 'captured' : 'failed',
    })
  check(/^pay_[a-zA-Z0-9]+$/.test(body.razorpay_payment_id), 'Invalid payment identifier')
  check(
    signed(
      o.gatewayId + '|' + body.razorpay_payment_id,
      body.razorpay_signature,
      env.RAZORPAY_KEY_SECRET,
    ),
    'Invalid payment signature',
    403,
  )
  return settle(o, await gateway.payments.fetch(body.razorpay_payment_id))
}
export async function reconcile(o) {
  if (o.paymentStatus === 'Refund pending') return refund(o, true)
  if (!demo && o.status === 'Pending' && o.gatewayId) {
    const { items } = await gateway.orders.fetchPayments(o.gatewayId)
    const p = items.find((p) => p.status === 'captured') || items.find((p) => p.status === 'failed')
    if (p) return settle(o, p)
  }
  return o
}
export async function cancel(o, status, message, by, releaseReservation = true) {
  check(o.paymentStatus === 'Paid' && !['Served', 'Completed'].includes(o.status), 'Cannot cancel', 409)
  o.status = status
  o.fulfilment = 'Stopped'
  o.history.push({ status, message, by })
  if (releaseReservation) await release(o)
  await ledger(o, 'Refund pending')
  await Refund.create({
    cafe: o.cafe,
    order: o,
    amount: o.total,
    status: 'Pending',
    history: [{ status: 'Pending' }],
  })
}
export async function refund(o, retry = false) {
  if (o.paymentStatus !== 'Refund pending') return o
  let r = await Refund.findOne({ order: o })
  let result
  if (demo) result = { id: 'demo_refund_' + o.id, status: 'processed', amount: o.total }
  else if (r.reference) result = await gateway.refunds.fetch(r.reference)
  else {
    if (retry) {
      const { items } = await gateway.payments.fetchMultipleRefund(o.transactionId)
      result = items.find((p) => p.receipt === o.id)
    }
    if (!result) {
      const lock = await Refund.findOneAndUpdate(
        {
          _id: r.id,
          $or: [
            { status: 'Pending' },
            { status: 'Sending', updatedAt: { $lt: new Date(Date.now() - 120000) } },
          ],
        },
        { $set: { status: 'Sending' } },
      )
      if (!lock) return o
      const resp = await fetch(
        'https://api.razorpay.com/v1/payments/' + encodeURIComponent(o.transactionId) + '/refund',
        {
          method: 'POST',
          headers: {
            Authorization:
              'Basic ' +
              Buffer.from(env.RAZORPAY_KEY_ID + ':' + env.RAZORPAY_KEY_SECRET).toString('base64'),
            'Content-Type': 'application/json',
            'X-Refund-Idempotency': o.id,
          },
          body: JSON.stringify({ amount: o.total, receipt: o.id }),
          signal: AbortSignal.timeout(15000),
        },
      )
      check(resp.ok, 'Refund pending reconciliation', 502)
      result = await resp.json()
    }
  }
  check(Number(result.amount) === o.total, 'Refund amount mismatch', 409)
  return atomic(async () => {
    const current = await Order.findById(o.id)
    if (current.paymentStatus !== 'Refund pending') return current
    await Refund.updateOne(
      { _id: r.id },
      {
        $set: { reference: result.id, status: result.status },
        $push: { history: { status: result.status } },
      },
    )
    if (result.status === 'processed') {
      await ledger(current, 'Refunded')
      await current.save()
    }
    return current
  })
}
export async function webhook(raw, signature) {
  check(!demo && signed(raw, signature, env.RAZORPAY_WEBHOOK_SECRET), 'Invalid webhook', 403)
  const { payload, event } = JSON.parse(raw)
  const p = payload.payment?.entity
  if (['payment.captured', 'payment.failed', 'order.paid'].includes(event) && p?.order_id) {
    const o = await Order.findOne({ gatewayId: p.order_id })
    if (o) return settle(o, p)
  }
  if (event === 'refund.processed') {
    const o = await Order.findOne({ transactionId: z.string().parse(payload.refund.entity.payment_id) })
    if (o) return refund(o, true)
  }
}

// Expire reservations independently of kitchen state. A late capture still creates a refund.
export async function expirePending(order) {
  return atomic(async () => {
    const o = await Order.findOne({ _id: order.id, status: 'Pending', expiresAt: { $lte: new Date() } })
    if (!o) return
    await release(o)
    o.status = 'Expired'
    o.fulfilment = 'Stopped'
    o.history.push({ status: 'Expired', message: 'Payment window closed' })
    await ledger(o, 'Expired')
    await o.save()
    return o
  })
}
export async function beforePayment(order) {
  check(order.status === 'Pending' && order.expiresAt > new Date(), 'Payment window closed', 409)
  const ids = [...new Set(order.lines.map((l) => String(l.item)))]
  const count = await Item.countDocuments({
    _id: { $in: ids },
    available: true,
    archived: { $ne: true },
  })
  check(count === ids.length, 'A dish is no longer available', 409)
}
