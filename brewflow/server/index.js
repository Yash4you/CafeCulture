import { once } from 'node:events'
import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import cookieParser from 'cookie-parser'
import { z } from 'zod'
import path from 'node:path'
import {
  branch,
  check,
  connect,
  Item,
  Order,
  Cart,
  Coupon,
  Review,
  Category,
  Request,
  env,
  demo,
  prod,
  origin,
} from './db.js'
import { sessions, realtime, guard, limit, scoped } from './security.js'
import {
  lines,
  id,
  quote,
  checkout,
  confirm,
  refund,
  webhook,
  reconcile,
  expirePending,
  beforePayment,
} from './checkout.js'
import { operations } from './staff.js'
import { invoice } from './documents.js'
const app = express(),
  server = createServer(app)
const trusted = (o) => o === origin || (!prod && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(o))
const corsOptions = { origin: (o, cb) => cb(null, !o || trusted(o)), credentials: true }
const sameSiteDev = (req) => !prod && req.headers['sec-fetch-site'] === 'same-origin'
const io = new Server(server, {
  cors: corsOptions,
  allowRequest: (req, cb) =>
    cb(null, !req.headers.origin || sameSiteDev(req) || trusted(req.headers.origin)),
})
const api = express.Router()
if (env.PROXY_HOPS) app.set('trust proxy', Number(env.PROXY_HOPS))
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'same-site' },
    contentSecurityPolicy: {
      directives: {
        'script-src': ["'self'", 'https://checkout.razorpay.com'],
        'img-src': ["'self'", 'data:', 'https://res.cloudinary.com', 'https://*.razorpay.com'],
        'frame-src': ['https://*.razorpay.com'],
        'connect-src': ["'self'", 'https://*.razorpay.com', 'wss:'],
        'upgrade-insecure-requests': prod ? [] : null,
      },
    },
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  }),
  cors(corsOptions),
  cookieParser(),
)
app.get('/api/health', async (req, res) => res.json({ ready: !!(await branch()), demo }))
app.post('/api/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const o = await webhook(req.body, req.get('x-razorpay-signature'))
  if (o && !o.$locals.replay) await publish(o)
  res.sendStatus(200)
})
app.use(
  '/api',
  limit(400),
  express.json({ limit: '80kb' }),
  (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.method !== 'GET')
      check(
        req.get('X-BrewFlow') === '1' &&
          (!req.get('origin') || sameSiteDev(req) || trusted(req.get('origin'))),
        'Invalid origin or CSRF header',
        403,
      )
    next()
  },
  scoped,
  api,
)
sessions(api, io)
const changed = realtime(io, api, (req) => {
  cookieParser()(req, {}, () => {})
  return req.cookies
})
async function publish(o) {
  await changed(o, o.status === 'Placed' ? 'New order · Table ' + o.number : o.paymentStatus)
  if (o.paymentStatus === 'Refund pending') await changed(await refund(o), 'Refund updated')
}
operations(api, io, changed)
const guest = guard()
api.get('/state', guest, async ({ cafe, guest, table }, res) => {
  const items = await Item.find({ cafe, archived: { $ne: true } })
    .sort('_id')
    .lean()
  const ratings = await Review.aggregate([
    { $match: { cafe: cafe._id, hidden: { $ne: true } } },
    { $unwind: '$dishes' },
    { $group: { _id: '$dishes.item', rating: { $avg: '$dishes.rating' } } },
  ])
  for (const i of items) i.rating = ratings.find((r) => r._id.equals(i._id))?.rating.toFixed(1)
  const orders = await Order.find({ guest })
    .sort('-createdAt')
    .select('-phone -customer -guest -key -history.by')
  res.json({
    cafe,
    number: table.number,
    session: guest.id,
    items,
    categories: await Category.find({ cafe }).sort('_id'),
    coupons: await Coupon.find({
      cafe,
      active: true,
      expires: { $gt: new Date() },
      $expr: { $lt: ['$used', '$limit'] },
    }),
    cart: (await Cart.findOne({ guest }))?.lines || [],
    orders,
    reviewed: await Review.distinct('order', { order: { $in: orders.map((o) => o.id) } }),
    requests: await Request.find({ guest, done: false }),
    demo,
    key: env.RAZORPAY_KEY_ID,
    pushKey: env.VAPID_PUBLIC_KEY,
  })
})
api.post('/cart', guest, async ({ body, cafe, guest }, res) => {
  const list = lines.parse(body.lines)
  await Cart.findOneAndUpdate({ guest }, { $set: { lines: list, cafe: cafe.id } }, { upsert: true })
  res.json(list)
})
api.post('/quote', guest, async (req, res) => res.json(await quote(req.cafe, req.body)))
api.post('/checkout', guest, limit(15), async (req, res) => {
  const o = await checkout(req)
  res.json(o)
  await changed(o)
})
async function owned(req) {
  const o = await Order.findOne({ _id: id.parse(req.params.id), guest: req.guest })
  check(o, 'Order not found', 404)
  return o
}
api.post('/orders/:id/preflight', guest, async (req, res) => {
  const o = await owned(req)
  check(!req.cafe.paused, 'Ordering is paused', 409)
  await beforePayment(o)
  res.json({ ok: true })
})
api.post('/orders/:id/pay', guest, async (req, res) => {
  const o = await owned(req)
  check(o.gatewayId, 'Finish checkout first', 409)
  const result = await confirm(o, req.body)
  if (!result.$locals.replay) await publish(result)
  res.json(result)
})
api.post('/orders/:id/reconcile', guest, limit(12), async (req, res) => {
  const o = await reconcile(await owned(req))
  await publish(o)
  res.json(o)
})
api.get(
  '/orders/:id/invoice',
  async (req, res, next) => {
    if (req.query.staff === '1') return guard('admin')(req, res, next)
    return guest(req, res, next)
  },
  async (req, res) => {
    const o = req.staff
      ? await Order.findOne({ _id: id.parse(req.params.id), cafe: req.cafe })
      : await owned(req)
    check(o, 'Order not found', 404)
    await invoice(o, res)
  },
)
api.post('/orders/:id/review', guest, async (req, res) => {
  const order = await owned(req),
    rating = z.number().int().min(1).max(5)
  check(['Served', 'Completed'].includes(order.status), 'Order not served', 409)
  const data = z
    .object({
      food: rating,
      service: rating,
      overall: rating,
      comment: z.string().trim().max(1000),
      ratings: z.array(rating).length(order.lines.length),
    })
    .parse(req.body)
  await Review.create({
    ...data,
    cafe: req.cafe,
    order,
    dishes: order.lines.map((l, i) => ({ item: l.item, rating: data.ratings[i] })),
  })
  io.to('catalog').emit('refresh')
  res.status(201).json({ ok: true })
})
api.post('/requests', guest, limit(8), async ({ body, cafe, guest, table }, res) => {
  const type = z.enum(['Call waiter', 'Water', 'Cutlery', 'Tissues']).parse(body.type)
  await Request.findOneAndUpdate(
    { guest, type, done: false },
    {
      $setOnInsert: {
        guest: guest.id,
        cafe: cafe.id,
        table: table.id,
        number: table.number,
        type,
        done: false,
      },
    },
    { upsert: true },
  )
  io.to('staff').emit('refresh', type + ' · Table ' + table.number)
  res.json({ ok: true })
})
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }))
app.use(express.static('client/dist'))
app.get('/{*path}', (req, res) => res.sendFile(path.resolve('client/dist/index.html')))
app.use((e, req, res, next) => {
  if (res.headersSent) return next(e)
  const invalid = e instanceof z.ZodError || ['CastError', 'ValidationError'].includes(e.name)
  const status = invalid ? 400 : e.code === 11000 || e.name === 'VersionError' ? 409 : e.status || 500
  if (status >= 500) console.error(e.name, e.code || '', prod ? '' : e.message)
  res.status(status).json({
    error: invalid
      ? 'Check your input ' + (e.issues?.[0]?.path?.join('.') || '')
      : e.code === 11000
        ? 'Already exists'
        : status >= 500
          ? 'Service unavailable. Please try again.'
          : e.message,
  })
})
let current
export async function start({ initializeDemo = false } = {}) {
  await connect()
  current = await branch()
  if (!current && demo && initializeDemo) {
    const { seed } = await import('./seed.js')
    console.log('Preparing BrewFlow demo data…')
    await seed()
    current = await branch()
  }
  if (prod) check(!current?.sandbox, 'Do not use demo data in production')
  if (demo) check(!current || current.sandbox, 'Demo payments require a demo branch')
  const port = Number(env.PORT || 4000)
  server.listen(port)
  await once(server, 'listening')
  console.log('BrewFlow listening', port, demo ? 'DEMO' : 'Razorpay')
  setInterval(() => maintain().catch(() => console.error('Payment maintenance failed')), 60000).unref()
}
let sweeping = false
async function maintain() {
  if (sweeping || !current) return
  sweeping = true
  try {
    const stale = await Order.find({
      cafe: current,
      status: 'Pending',
      expiresAt: { $lte: new Date() },
    }).limit(100)
    for (const o of stale) {
      const result = await expirePending(o)
      if (result) await changed(result, 'Payment expired')
    }
    if (!demo) {
      const unsettled = await Order.find({
        cafe: current,
        $or: [
          {
            status: 'Pending',
            gatewayId: { $exists: true },
            createdAt: { $lt: new Date(Date.now() - 90000) },
          },
          { paymentStatus: 'Refund pending' },
        ],
      })
        .sort('updatedAt')
        .limit(30)
      for (const order of unsettled) {
        try {
          const result = await reconcile(order)
          if (result.paymentStatus !== order.paymentStatus) await publish(result)
        } catch {
          console.error('Reconciliation failed', order.id)
        }
      }
    }
  } finally {
    sweeping = false
  }
}
if (process.argv[1] === import.meta.filename) await start()
