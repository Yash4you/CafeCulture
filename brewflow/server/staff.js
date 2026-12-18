import bcrypt from 'bcrypt'
import multer from 'multer'
import { v2 as cloudinary } from 'cloudinary'
import { z } from 'zod'
import {
  Cafe,
  User,
  Staff,
  Table,
  Visit,
  Order,
  Item,
  Category,
  Coupon,
  Review,
  Request,
  Log,
  Payment,
  Refund,
  atomic,
  token,
  env,
  check,
} from './db.js'
import { guard, audit } from './security.js'
import { id, cancel, reconcile, refund } from './checkout.js'
import { printQR } from './documents.js'
const admin = guard('admin'),
  crew = guard('admin', 'chef', 'waiter'),
  chef = guard('admin', 'chef'),
  waiter = guard('admin', 'waiter')
const name = z.string().trim().min(1).max(85),
  short = z.string().trim().max(200).default(''),
  bool = z.boolean(),
  amount = z.number().int().min(0).max(10000000)
const image = z.string().regex(/^(\/images\/[\w-]+\.webp|https:\/\/res\.cloudinary\.com\/[\w/.%-]+)$/)
const options = z
  .array(z.object({ name, price: amount }))
  .max(12)
  .refine((a) => new Set(a.map((o) => o.name)).size === a.length)
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const schemas = {
  items: [
    Item,
    z
      .object({
        category: id,
        name,
        image,
        description: name,
        ingredients: short,
        allergens: short,
        price: amount.min(100),
        discount: amount,
        minutes: z.number().int().min(1).max(240),
        veg: bool,
        available: bool,
        bestseller: bool,
        featured: bool,
        spicy: bool,
        extras: options,
        sizes: options,
      })
      .refine((v) => v.price > v.discount),
  ],
  categories: [Category, z.object({ name })],
  tables: [
    Table,
    z.object({ number: z.string().regex(/^[\w-]{1,15}$/), capacity: z.number().int().min(1).max(200) }),
  ],
  coupons: [
    Coupon,
    z
      .object({
        code: name.toUpperCase().regex(/^[A-Z0-9_-]+$/),
        kind: z.enum(['percent', 'fixed']),
        value: amount.min(1),
        minimum: amount,
        limit: z.number().int().positive(),
        expires: z.coerce.date(),
        start: clock.or(z.literal('')),
        end: clock.or(z.literal('')),
        combo: z.array(name),
        active: bool,
      })
      .refine((c) => c.kind !== 'percent' || c.value <= 100),
  ],
  settings: [
    Cafe,
    z.object({
      name,
      address: short,
      contact: short,
      gstin: short,
      logo: image.or(z.literal('')).optional(),
      open: clock,
      close: clock,
      currency: z.literal('INR'),
      tax: z.number().min(0).max(100),
      paused: bool,
      staffMode: bool,
      notifications: bool,
      invoicePrefix: name.max(12),
    }),
  ],
}
export function operations(api, io, changed) {
  api.get('/staff', crew, async ({ staff, cafe }, res) => {
    const role = staff.role,
      isAdmin = role === 'admin'
    const orders = await Order.find({
      cafe,
      ...(isAdmin
        ? {}
        : {
            paidAt: { $exists: true },
            $or: [
              { status: { $nin: ['Completed', 'Cancelled', 'Rejected'] } },
              { createdAt: { $gte: new Date(Date.now() - 86400000) } },
            ],
          }),
    })
      .select(isAdmin ? '' : '-phone -customer -transactionId -gatewayId -key -guest')
      .sort('-createdAt')
    res.json({
      staff,
      cafe,
      orders,
      items: await Item.find({ cafe, archived: { $ne: true } }),
      categories: await Category.find({ cafe }),
      tables: await Table.find({ cafe }).select(isAdmin ? '' : '-token'),
      requests: await Request.find({ cafe, done: false }).select('-guest'),
      pushKey: env.VAPID_PUBLIC_KEY,
      ...(isAdmin
        ? {
            users: await Staff.find({ cafe }).populate('user'),
            logs: await Log.find({ cafe }).sort('-createdAt').limit(200),
            coupons: await Coupon.find({ cafe }),
            reviews: await Review.find({ cafe }).sort('-createdAt'),
            payments: await Payment.find({ cafe }).sort('-createdAt'),
            refunds: await Refund.find({ cafe }),
          }
        : {}),
    })
  })
  api.get('/tables/:id/qr/:format', admin, printQR)
  api.post('/manage/:kind', admin, async (req, res) => {
    const { kind } = req.params,
      { body, cafe } = req
    check(Object.hasOwn(schemas, kind))
    const [Model, schema] = schemas[kind],
      value = schema.parse(body)
    if (kind === 'items') check(await Category.exists({ _id: value.category, cafe }), 'Unknown category')
    const filter =
      kind === 'settings' ? { _id: cafe.id } : body._id ? { _id: id.parse(body._id), cafe } : null
    const doc = filter
      ? await Model.findOneAndUpdate(
          filter,
          { $set: value },
          { returnDocument: 'after', runValidators: true },
        )
      : await Model.create({ ...value, cafe })
    check(doc, 'Record missing', 404)
    await audit(req, 'Saved ' + kind, doc.id)
    io.to('catalog').emit('refresh')
    res.json(doc)
  })
  api.post(
    '/upload',
    admin,
    multer({ limits: { fileSize: 5000000 } }).single('image'),
    async (req, res) => {
      check(env.CLOUDINARY_URL, 'Configure Cloudinary to upload images', 503)
      check(req.file && /^image\/(png|jpeg|webp)$/.test(req.file.mimetype), 'Choose a PNG, JPEG or WebP')
      const result = await cloudinary.uploader.upload(
        'data:' + req.file.mimetype + ';base64,' + req.file.buffer.toString('base64'),
        { folder: 'brewflow', allowed_formats: ['png', 'jpg', 'jpeg', 'webp'], format: 'jpg' },
      )
      res.json({ image: result.secure_url })
    },
  )
  api.post('/accounts', admin, async (req, res) => {
    const { cafe } = req
    const value = z
      .object({
        _id: id.optional(),
        email: z.email().toLowerCase(),
        name,
        role: z.enum(['chef', 'waiter', 'admin']),
        active: bool,
        password: z.string().min(10).max(72).optional(),
      })
      .parse(req.body)
    check(value._id !== req.staff.id, 'Use another administrator to edit your account')
    check(value._id || value.password, 'A password is required')
    const password = value.password && (await bcrypt.hash(value.password, 12))
    await atomic(async () => {
      const staff = value._id
        ? await Staff.findOne({ _id: value._id, cafe }).populate('user')
        : new Staff({ cafe })
      check(staff)
      const user = staff.user || new User({ cafe })
      user.email = value.email
      user.active = value.active
      user.version++
      if (password) user.password = password
      await user.save()
      staff.set({ user: user.id, name: value.name, role: value.role })
      await staff.save()
      await audit(req, 'Staff access changed', staff.id)
    })
    if (value._id) io.in('staff:' + value._id).disconnectSockets()
    io.to('staff').emit('refresh')
    res.json({ ok: true })
  })
  api.post('/items/:id/:action', chef, async (req, res) => {
    const action = z.enum(['availability', 'archive']).parse(req.params.action)
    check(action !== 'archive' || req.staff.role === 'admin', 'Forbidden', 403)
    const item = await Item.findOneAndUpdate(
      { _id: id.parse(req.params.id), cafe: req.cafe },
      {
        $set:
          action === 'archive'
            ? { archived: true, available: false }
            : { available: bool.parse(req.body.available) },
      },
      { returnDocument: 'after' },
    )
    check(item)
    await audit(req, action, item.id)
    io.to('catalog').emit('refresh')
    res.json(item)
  })
  api.post('/reviews/:id', admin, async (req, res) => {
    const review = await Review.findOneAndUpdate(
      { _id: id.parse(req.params.id), cafe: req.cafe },
      { $set: { hidden: bool.parse(req.body.hidden) } },
    )
    check(review)
    await audit(req, 'Moderate review', review.id)
    io.to('catalog').emit('refresh')
    res.json({ ok: true })
  })
  api.post('/requests/:id', waiter, async (req, res) => {
    const r = await Request.findOneAndUpdate(
      { _id: id.parse(req.params.id), cafe: req.cafe, done: false },
      { $set: { done: true } },
    )
    check(r, 'Already handled', 409)
    await audit(req, 'Resolved ' + r.type, r.id)
    io.to('guest:' + r.guest).emit('refresh', 'Your request has been handled')
    io.to('staff').emit('refresh')
    res.json({ ok: true })
  })
  api.post('/tables/:id/:action', waiter, async (req, res) => {
    const action = z
      .enum(['open', 'close', 'clean', 'regenerate', 'activate', 'deactivate'])
      .parse(req.params.action)
    check(req.staff.role === 'admin' || ['open', 'close', 'clean'].includes(action), 'Forbidden', 403)
    const table = await atomic(async () => {
      const t = await Table.findOne({ _id: id.parse(req.params.id), cafe: req.cafe })
      check(t)
      if (['close', 'regenerate', 'deactivate'].includes(action)) {
        await Visit.updateOne({ table: t, generation: t.generation }, { $set: { closedAt: new Date() } })
        t.generation++
        t.opened = false
        t.status = 'Cleaning'
      }
      if (action === 'open') {
        t.opened = true
        t.status = 'Occupied'
      }
      if (action === 'clean') {
        check(t.status === 'Cleaning', 'Close the visit first')
        t.status = 'Available'
      }
      if (action === 'regenerate') t.token = token()
      if (action === 'activate' || action === 'deactivate') t.active = action === 'activate'
      await t.save()
      await audit(req, 'Table ' + action, t.id)
      return t
    })
    io.to('catalog').emit('refresh')
    if (['close', 'regenerate', 'deactivate'].includes(action))
      io.in('table:' + table.id).disconnectSockets()
    res.json({ status: table.status })
  })
  api.post('/orders/:id/action', crew, async (req, res) => {
    const { cafe, staff, body } = req
    const action = z.string().parse(body.action),
      filter = { _id: id.parse(req.params.id), cafe }
    const adminOnly = ['Cancelled', 'Reconcile', 'Refund'],
      service = ['Served', 'Completed']
    check(
      staff.role === 'admin' ||
        (!adminOnly.includes(action) &&
          (service.includes(action) ? staff.role === 'waiter' : staff.role === 'chef')),
      'Forbidden',
      403,
    )
    let o
    if (['Reconcile', 'Refund'].includes(action)) {
      o = await Order.findOne(filter)
      check(o)
      if (action === 'Refund') check(o.paymentStatus === 'Refund pending', 'Cancel the order first')
      o = await reconcile(o)
      await audit(req, action, o.id)
    } else {
      o = await atomic(async () => {
        const order = await Order.findOne(filter)
        check(
          order && order.paymentStatus === 'Paid' && order.status !== 'Completed',
          'Order is not active',
          409,
        )
        const by = staff.name
        if (['Rejected', 'Cancelled'].includes(action)) {
          check(
            action !== 'Rejected' || ['Placed', 'Accepted'].includes(order.status),
            'Already in preparation',
            409,
          )
          await cancel(order, action, name.parse(body.reason), by)
        } else {
          const transitions = {
            Placed: 'Accepted',
            Accepted: 'Preparing',
            Preparing: 'Almost Ready',
            'Almost Ready': 'Ready to Serve',
            'Ready to Serve': 'Served',
            Served: 'Completed',
          }
          let message
          if (action === 'Dish') {
            check(['Preparing', 'Almost Ready'].includes(order.status), 'Start preparing first', 409)
            const line = order.lines.id(id.parse(body.line))
            check(line && !line.ready, 'Already ready', 409)
            line.ready = true
            message = line.name + ' is ready'
          } else if (action === 'ETA') {
            check(['Placed', 'Accepted', 'Preparing', 'Almost Ready'].includes(order.status))
            order.eta = z.number().int().min(1).max(240).parse(body.minutes)
            order.due = new Date(Date.now() + order.eta * 60000)
            message = 'Updated ETA ' + order.eta + ' min'
          } else if (action === 'Notify') {
            check(order.status === 'Ready to Serve')
            message = 'Waiter notified'
          } else {
            check(transitions[order.status] === action, 'Invalid order transition', 409)
            if (action === 'Ready to Serve')
              check(
                order.lines.every((l) => l.ready),
                'Mark all dishes ready first',
              )
            order.status = action
            order.fulfilment = service.includes(action)
              ? 'Delivered'
              : action === 'Ready to Serve'
                ? 'Ready'
                : 'In kitchen'
          }
          order.history.push({ status: order.status, by, message })
        }
        await order.save()
        await audit(req, action, order.id)
        return order
      })
    }
    await changed(o, 'Table ' + o.number + ' · ' + (o.history.at(-1).message || o.status))
    if (o.paymentStatus === 'Refund pending') {
      o = await refund(o)
      await changed(o, o.paymentStatus)
    }
    res.json({ status: o.status, paymentStatus: o.paymentStatus })
  })
}
