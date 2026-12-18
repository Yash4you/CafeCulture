// Isolated gateway contract test. No network calls to Razorpay and no usable credentials.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHmac } from 'node:crypto'
import mongoose from 'mongoose'
test('signed capture validates order amount, currency and replay against MongoDB', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test')
  assert.match(process.env.MONGODB_URI, /\/brewflow_test_/)
  const secret = randomUUID()
  Object.assign(process.env, {
    PAYMENTS: 'razorpay',
    RAZORPAY_KEY_ID: 'rzp_test_fixture',
    RAZORPAY_KEY_SECRET: randomUUID(),
    RAZORPAY_WEBHOOK_SECRET: secret,
  })
  const { connect, Order, Invoice, Payment, Guest, Table, Visit, Item, branch } =
    await import('../server/db.js')
  const { webhook, confirm } = await import('../server/checkout.js')
  await connect()
  t.after(() => mongoose.disconnect())
  const cafe = await branch()
  const table = await Table.findOne({ cafe, number: '17' })
  const visit = await Visit.create({ table, cafe, generation: table.generation })
  const guest = await Guest.create({
    table,
    cafe,
    visit,
    generation: table.generation,
    expires: new Date(Date.now() + 3600000),
  })
  const item = await Item.findOne({ cafe, available: true })
  const order = await Order.create({
    cafe,
    guest,
    table,
    key: randomUUID(),
    number: table.number,
    gatewayId: 'order_fixture',
    status: 'Pending',
    paymentStatus: 'Pending',
    fulfilment: 'Unconfirmed',
    subtotal: 10000,
    tax: 500,
    taxRate: 5,
    discount: 0,
    tip: 0,
    total: 10500,
    eta: 12,
    lines: [{ item, unit: 10000, qty: 1, name: item.name, category: 'Coffee' }],
  })
  await Payment.create({ order, cafe, status: 'Pending', amount: order.total })
  const entity = {
    id: 'pay_fixture',
    order_id: order.gatewayId,
    status: 'captured',
    amount: 10500,
    currency: 'INR',
    method: 'upi',
  }
  const raw = (patch) =>
    Buffer.from(
      JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { ...entity, ...patch } } },
      }),
    )
  const sign = (payload) => createHmac('sha256', secret).update(payload).digest('hex')
  const capture = (payload) => webhook(payload, sign(payload))
  await assert.rejects(
    confirm(order, { razorpay_payment_id: entity.id, razorpay_signature: '0'.repeat(64) }),
    /signature/,
  )
  await assert.rejects(webhook(raw(), sign(raw({ amount: 99 }))), /webhook/)
  await assert.rejects(capture(raw({ currency: 'USD' })), /mismatch/)
  await assert.rejects(capture(raw({ amount: 1 })), /mismatch/)
  await assert.rejects(capture(raw({ status: 'authorized' })), /capture/)
  assert.equal((await Order.findById(order.id)).paymentStatus, 'Pending')
  await Promise.all([capture(raw()), capture(raw())])
  assert.equal(await Invoice.countDocuments({ order }), 1)
  assert.equal((await Order.findById(order.id)).paymentStatus, 'Paid')
  assert.equal((await Payment.findOne({ order })).transactionId, entity.id)
})
