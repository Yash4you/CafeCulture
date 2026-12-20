import 'dotenv/config'
import mongoose from 'mongoose'
import { randomBytes } from 'node:crypto'
export const env = process.env,
  prod = env.NODE_ENV === 'production'
export const demo = !prod && (env.PAYMENTS || 'demo') === 'demo'
export const token = () => randomBytes(32).toString('hex')
export const secret = env.JWT_SECRET || (!prod && token())
export const origin = env.CLIENT_ORIGIN || 'http://localhost:5173'
export const uri = env.MONGODB_URI || 'mongodb://127.0.0.1:27017/brewflow_demo?directConnection=true'
if (
  prod &&
  (!secret ||
    secret.length < 48 ||
    !env.MONGODB_URI ||
    !env.CLIENT_ORIGIN?.startsWith('https://') ||
    env.PAYMENTS !== 'razorpay' ||
    !env.RAZORPAY_KEY_ID?.startsWith('rzp_live_') ||
    !env.RAZORPAY_KEY_SECRET ||
    !env.RAZORPAY_WEBHOOK_SECRET)
)
  throw Error('Missing production configuration')
if (!prod && !demo && !env.RAZORPAY_KEY_ID?.startsWith('rzp_test_'))
  throw Error('Use test keys in development')
mongoose.set('transactionAsyncLocalStorage', true)
// A standalone MongoDB server cannot run multi-document transactions.
// Serialize demo writes in this process. Real payments always require transactions.
let standalone = false
let writeQueue = Promise.resolve()
export function atomic(fn) {
  if (!standalone) return mongoose.connection.transaction(fn)
  const result = writeQueue.then(() => fn())
  writeQueue = result.catch(() => {})
  return result
}
const { Schema } = mongoose
const ref = (model, required = true) => ({
  type: Schema.Types.ObjectId,
  ref: model,
  required,
  index: true,
})
const required = { type: String, required: true }
const money = { type: Number, required: true, min: 0, validate: Number.isSafeInteger }
function model(name, fields, index, options = {}) {
  const schema = new Schema(
    { ...(name === 'Cafe' ? {} : { cafe: ref('Cafe') }), ...fields },
    { timestamps: true, ...options },
  )
  if (index) {
    if (Object.keys(index).length === 1) schema.path(Object.keys(index)[0]).index(false)
    schema.index(index, { unique: true })
  }
  return mongoose.model(name, schema)
}
export const Cafe = model('Cafe', {
  slug: { ...required, unique: true },
  name: required,
  address: String,
  logo: String,
  contact: String,
  gstin: String,
  open: String,
  close: String,
  currency: { type: String, default: 'INR' },
  tax: { type: Number, default: 5 },
  paused: Boolean,
  staffMode: Boolean,
  notifications: { type: Boolean, default: true },
  invoicePrefix: { type: String, default: 'BF' },
  sandbox: Boolean,
})
export const User = model(
  'User',
  {
    email: required,
    password: { ...required, select: false },
    active: Boolean,
    version: { type: Number, default: 0 },
  },
  { cafe: 1, email: 1 },
)
export const Staff = model(
  'Staff',
  { user: ref('User'), name: required, role: { ...required, enum: ['admin', 'chef', 'waiter'] } },
  { user: 1 },
)
export const Table = model(
  'Table',
  {
    number: required,
    capacity: Number,
    token: { ...required, unique: true, default: token },
    active: { type: Boolean, default: true },
    status: { type: String, default: 'Available' },
    generation: { type: Number, default: 0 },
    opened: Boolean,
  },
  { cafe: 1, number: 1 },
)
export const Visit = model(
  'TableSession',
  { table: ref('Table'), generation: Number, closedAt: Date },
  { table: 1, generation: 1 },
)
export const Guest = model('CustomerSession', {
  table: ref('Table'),
  visit: ref('TableSession'),
  generation: Number,
  expires: { type: Date, required: true, index: true },
})
export const Category = model('Category', { name: required }, { cafe: 1, name: 1 })
const AddOn = new Schema({ name: required, price: money }, { _id: false, timestamps: true })
export const Item = model(
  'MenuItem',
  {
    category: ref('Category'),
    name: required,
    image: required,
    description: required,
    ingredients: String,
    allergens: String,
    price: money,
    discount: { type: Number, default: 0 },
    minutes: Number,
    veg: Boolean,
    available: Boolean,
    bestseller: Boolean,
    featured: Boolean,
    spicy: Boolean,
    extras: [AddOn],
    sizes: [AddOn],
    archived: Boolean,
  },
  { cafe: 1, name: 1 },
)
export const Cart = model(
  'Cart',
  { guest: ref('CustomerSession'), lines: [Schema.Types.Mixed] },
  { guest: 1 },
)
export const Coupon = model(
  'Coupon',
  {
    code: required,
    kind: String,
    value: Number,
    minimum: money,
    expires: Date,
    limit: Number,
    used: { type: Number, default: 0 },
    start: String,
    end: String,
    combo: [String],
    active: Boolean,
  },
  { cafe: 1, code: 1 },
)
const OrderItem = new Schema(
  {
    item: ref('MenuItem'),
    name: required,
    image: String,
    category: required,
    qty: { type: Number, required: true, min: 1 },
    size: String,
    extras: [String],
    spice: String,
    note: String,
    unit: money,
    ready: Boolean,
  },
  { timestamps: true },
)
const History = new Schema(
  { status: required, at: { type: Date, default: Date.now }, by: String, message: String },
  { timestamps: true },
)
export const Order = model(
  'Order',
  {
    guest: ref('CustomerSession'),
    table: ref('Table'),
    number: required,
    key: required,
    expiresAt: { type: Date, index: true },
    customer: String,
    phone: String,
    lines: [OrderItem],
    subtotal: money,
    discount: money,
    tax: money,
    taxRate: Number,
    tip: money,
    total: money,
    coupon: String,
    eta: Number,
    due: Date,
    status: { ...required, index: true },
    paymentStatus: required,
    fulfilment: required,
    history: [History],
    gatewayId: { type: String, unique: true, sparse: true },
    paidAt: Date,
    method: String,
    transactionId: String,
    invoiceNumber: String,
    branch: { name: String, address: String, contact: String, gstin: String, logo: String },
  },
  { guest: 1, key: 1 },
  { optimisticConcurrency: true },
)
Order.schema.index({ cafe: 1, createdAt: -1 })
export const Payment = model(
  'Payment',
  {
    order: ref('Order'),
    gatewayId: String,
    transactionId: String,
    amount: money,
    status: required,
    history: [History],
  },
  { order: 1 },
)
export const Refund = model(
  'Refund',
  { order: ref('Order'), reference: String, amount: money, status: required, history: [History] },
  { order: 1 },
)
export const Invoice = model('Invoice', { order: ref('Order'), number: required }, { order: 1 })
export const Review = model(
  'Review',
  {
    order: ref('Order'),
    food: Number,
    service: Number,
    overall: Number,
    comment: String,
    dishes: [{ item: ref('MenuItem'), rating: Number }],
    hidden: Boolean,
  },
  { order: 1 },
)
export const Notice = model('Notification', {
  guest: ref('CustomerSession', false),
  staff: ref('Staff', false),
  subscription: Object,
  message: String,
  order: ref('Order', false),
})
export const Request = model('ServiceRequest', {
  guest: ref('CustomerSession'),
  table: ref('Table'),
  number: String,
  type: required,
  done: Boolean,
})
export const Log = model('ActivityLog', {
  staff: ref('Staff'),
  name: String,
  action: required,
  target: String,
})
export async function connect() {
  await mongoose.connect(uri, { autoIndex: false, serverSelectionTimeoutMS: 6000 })
  const hello = await mongoose.connection.db.admin().command({ hello: 1 })
  standalone = !hello.setName && hello.msg !== 'isdbgrid'
  const fixture = env.NODE_ENV === 'test' && mongoose.connection.name.startsWith('brewflow_test_')
  if (standalone && (prod || (!demo && !fixture))) {
    await mongoose.disconnect()
    throw Error(
      'Real payments require MongoDB Atlas or a replica set. Use PAYMENTS=demo for standalone MongoDB.',
    )
  }
  await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()))
  console.log(
    'MongoDB connected:',
    mongoose.connection.name,
    standalone ? '(standalone)' : '(transactions enabled)',
  )
}
export const branch = () => Cafe.findOne({ slug: env.BRANCH || 'brewflow' })
export const time = (d) =>
  new Date(d).toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
  })
export function check(condition, message = 'Invalid request', status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}
