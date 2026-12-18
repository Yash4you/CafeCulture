import jwt from 'jsonwebtoken'
import bcrypt from 'bcrypt'
import { z } from 'zod'
import { rateLimit } from 'express-rate-limit'
import * as webpush from 'web-push'
import {
  User,
  Guest,
  Staff,
  Order,
  Table,
  Visit,
  Notice,
  Log,
  branch,
  secret,
  prod,
  env,
  check,
  atomic,
  demo,
} from './db.js'
export const limit = (n, windowMs = 60000) =>
  rateLimit({ limit: n, windowMs, message: { error: 'Too many requests. Please wait.' } })
export const scoped = async (req, res, next) => {
  req.cafe = await branch()
  check(req.cafe && !(prod && req.cafe.sandbox), 'Café has not been configured', 503)
  next()
}
const cookie = { httpOnly: true, sameSite: 'lax', secure: prod, path: '/' }
function issue(res, kind, claims, hours) {
  const maxAge = hours * 3600000
  res.cookie(kind, jwt.sign({ ...claims, kind }, secret, { expiresIn: maxAge / 1000 }), {
    ...cookie,
    maxAge,
  })
}
export async function identity(cookies, kind, cafe) {
  let claims
  try {
    claims = jwt.verify(cookies[kind], secret, { algorithms: ['HS256'] })
  } catch {}
  check(claims?.kind === kind, 'Please sign in or scan your table QR code', 401)
  if (kind === 'staff') {
    const staff = await Staff.findOne({ _id: claims.id, cafe }).populate('user')
    check(staff?.user?.active && staff.user.version === claims.v, 'Sign in again', 401)
    return { staff }
  }
  const guest = await Guest.findOne({ _id: claims.id, cafe, expires: { $gt: new Date() } })
  const table =
    guest &&
    (await Table.findOne({ _id: guest.table, generation: guest.generation, active: true, cafe }))
  check(
    table && (!cafe.staffMode || table.opened),
    'Session expired. Ask staff to open the table and scan again.',
    401,
  )
  return { guest, table }
}
export const guard =
  (...roles) =>
  async (req, res, next) => {
    const kind = roles.length ? 'staff' : 'guest'
    Object.assign(req, await identity(req.cookies, kind, req.cafe))
    if (roles.length) check(roles.includes(req.staff.role), 'Not authorized', 403)
    next()
  }
export const audit = (req, action, target = '') =>
  Log.create({ cafe: req.cafe, staff: req.staff, name: req.staff.name, action, target })
export function sessions(api, io) {
  api.post('/login', limit(12, 300000), async (req, res) => {
    const { email, password } = z
      .object({ email: z.email(), password: z.string().max(72) })
      .parse(req.body)

    const user = await User.findOne({ cafe: req.cafe, email: email.toLowerCase(), active: true }).select(
      '+password',
    )
    check(user && (await bcrypt.compare(password, user.password)), 'Incorrect sign-in details', 401)
    const staff = await Staff.findOne({ user })
    issue(res, 'staff', { id: staff.id, v: user.version }, 10)
    await audit({ ...req, staff }, 'Sign in')
    res.json({ role: staff.role })
  })
  api.post('/logout', async (req, res) => {
    const auth = await identity(req.cookies, 'staff', req.cafe).catch(() => null)
    if (auth) {
      await User.updateOne({ _id: auth.staff.user._id }, { $inc: { version: 1 } })
      io.in('staff:' + auth.staff.id).disconnectSockets()
      await Notice.deleteMany({ staff: auth.staff.id, subscription: { $exists: true } })
      await audit({ ...req, ...auth }, 'Sign out')
    }
    res.clearCookie('staff', cookie).json({ ok: true })
  })
  api.post('/scan', limit(40), async (req, res) => {
    const { cafe } = req
    const key = z.string().max(100).parse(req.body.token)
    const lookup = demo && key === 'demo' ? { number: '05' } : { token: key }
    const table = await Table.findOne({ cafe, active: true, ...lookup })
    check(table, 'Invalid or disabled table QR code', 404)
    check(!cafe.staffMode || table.opened, 'Ask your waiter to open this table', 403)
    const prior = await identity(req.cookies, 'guest', cafe).catch(() => null)
    if (!prior?.table.equals(table)) {
      const guest = await atomic(async () => {
        const t = await Table.findOneAndUpdate(
          { _id: table.id, generation: table.generation, active: true },
          { $set: { status: 'Occupied' } },
        )
        check(t, 'Scan again', 409)
        const generation = table.generation
        const visit = await Visit.findOneAndUpdate(
          { cafe, table, generation },
          { $setOnInsert: { cafe: cafe.id, table: table.id, generation } },
          { upsert: true, returnDocument: 'after' },
        )
        return Guest.create({ cafe, table, visit, generation, expires: new Date(Date.now() + 14400000) })
      })
      issue(res, 'guest', { id: guest.id }, 4)
      io.to('staff').emit('refresh')
    }
    res.json({ number: table.number })
  })
}
const pushEnabled = env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT
if (pushEnabled) webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY)
export function realtime(io, api, parseCookies) {
  io.use(async (socket, next) => {
    try {
      const kind = socket.handshake.auth.staff ? 'staff' : 'guest'
      const auth = await identity(parseCookies(socket.request), kind, await branch())
      const claims = jwt.verify(parseCookies(socket.request)[kind], secret)
      const expiry = setTimeout(
        () => socket.disconnect(true),
        Math.max(0, claims.exp * 1000 - Date.now()),
      )
      socket.on('disconnect', () => clearTimeout(expiry))
      if (auth.staff) socket.join(['staff', 'staff:' + auth.staff.id])
      else {
        socket.join(['guest:' + auth.guest.id, 'table:' + auth.table.id])
        for (const o of await Order.find({ guest: auth.guest }).select('_id'))
          socket.join('order:' + o.id)
      }
      socket.join('catalog')
      next()
    } catch {
      next(new Error('Unauthorized'))
    }
  })
  api.post('/push', async (req, res) => {
    check(pushEnabled, 'Push is disabled', 409)
    const { guest, staff } = await identity(req.cookies, req.body.staff ? 'staff' : 'guest', req.cafe)
    const subscription = z
      .object({
        endpoint: z.url().max(2048),
        keys: z.object({ auth: z.string().max(200), p256dh: z.string().max(200) }),
      })
      .parse(req.body.subscription)
    const url = new URL(subscription.endpoint)
    check(
      url.protocol === 'https:' &&
        !url.port &&
        /^(fcm\.googleapis\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com)$/.test(
          url.hostname,
        ),
      'Unsupported push provider',
    )
    await Notice.findOneAndUpdate(
      { 'subscription.endpoint': subscription.endpoint },
      {
        $set: { cafe: req.cafe._id, guest: guest?._id || null, staff: staff?._id || null, subscription },
      },
      { upsert: true },
    )
    res.json({ ok: true })
  })
  return async function changed(o, message) {
    if (!o) return
    const room = 'order:' + o.id
    io.in('guest:' + o.guest).socketsJoin(room)
    io.to(room).to('staff').emit('refresh', message)
    if (pushEnabled && message && (await branch()).notifications) {
      const subscriptions = await Notice.find({
        cafe: o.cafe,
        subscription: { $exists: true },
        $or: [{ guest: o.guest }, { staff: { $ne: null } }],
      })
      for (const n of subscriptions)
        webpush
          .sendNotification(n.subscription, JSON.stringify({ message: 'Check BrewFlow for updates' }))
          .catch((e) => {
            if ([404, 410].includes(e.statusCode)) n.deleteOne().catch(() => {})
          })
    }
  }
}
