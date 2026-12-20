import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHmac } from 'node:crypto'
import { signed } from '../server/checkout.js'
import { io } from 'socket.io-client'
const base = process.env.TEST_URL || 'http://localhost:4100'
function client() {
  let cookie = ''
  async function call(path, body, status = 200) {
    const resp = await fetch(base + '/api' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-BrewFlow': '1', Cookie: cookie },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (resp.headers.has('set-cookie')) cookie = resp.headers.get('set-cookie').split(';')[0]
    const result = resp.headers.get('content-type').includes('json')
      ? await resp.json()
      : Buffer.from(await resp.arrayBuffer())
    assert.equal(resp.status, status, path + ' ' + resp.status + ' ' + result.error)
    return result
  }
  call.login = (role) => call('/login', { email: role + '@brewflow.test', password: 'BrewDemo!24' })
  call.listen = () => io(base, { extraHeaders: { Cookie: cookie }, transports: ['websocket'] })
  return call
}
test('HMAC rejects tampering, including wrong webhook bytes', () => {
  const payload = Buffer.from('{"ok":true}')
  const mac = createHmac('sha256', 'test').update(payload).digest('hex')
  assert(signed(payload, mac, 'test'))
  assert(!signed('x', mac, 'test'))
  assert(!signed(payload, '0', 'test'))
})
test('checkout, isolation, transitions, retries, refunds and expired QR', async (t) => {
  const admin = client(),
    chef = client(),
    waiter = client(),
    a = client(),
    b = client()
  assert((await a('/health')).demo)
  await a('/staff', null, 401)
  await a('/webhook', {}, 403)
  await a('/scan', { token: 'invalid' }, 404)
  await admin.login('admin')
  await chef.login('chef')
  await waiter.login('waiter')
  await chef('/manage/tables', {}, 403)
  const number = 'A' + Date.now()
  const table = await admin('/manage/tables', { number, capacity: 3 })
  const scan = { token: table.token }
  await a('/scan', scan)
  await b('/scan', scan)
  const sa = a.listen(),
    sb = b.listen()
  t.after(() => {
    sa.close()
    sb.close()
  })
  await Promise.all(
    [sa, sb].map((s) => new Promise((ok, fail) => s.once('connect', ok).once('connect_error', fail))),
  )
  const received = [],
    foreign = []
  sa.on('refresh', (m) => received.push(m))
  sb.on('refresh', (m) => foreign.push(m))
  const item = (await a('/state')).items.find((i) => i.name === 'Margherita Pizza')
  const lines = [
    {
      item: item._id,
      size: 'Medium',
      extras: ['Extra cheese'],
      qty: 2,
      spice: 'Mild',
      note: 'no onion',
      price: 1,
    },
  ]
  const body = { lines, tip: 1000, coupon: 'BREW10', key: randomUUID() }
  await a('/cart', { lines })
  assert.equal((await a('/state')).cart[0].note, 'no onion')
  assert.equal((await b('/state')).cart.length, 0)
  const quote = await a('/quote', body)
  assert.equal(quote.subtotal, 69600)
  assert.equal(quote.total, 66772)
  await a('/checkout', { ...body, total: 1 }, 409)
  body.total = quote.total
  await chef('/items/' + item._id + '/availability', { available: false })
  try {
    await a('/checkout', body, 409)
  } finally {
    await chef('/items/' + item._id + '/availability', { available: true })
  }
  const o = await a('/checkout', body)
  assert.equal(o._id, (await a('/checkout', body))._id)
  const url = '/orders/' + o._id
  const act = (who, action, fields = {}, status = 200) =>
    who(url + '/action', { action, ...fields }, status)
  await b(url + '/pay', { result: 'success' }, 404)
  await b(url + '/invoice', null, 404)
  await act(chef, 'Accepted', {}, 409)
  assert.equal((await a(url + '/pay', { result: 'failure' })).paymentStatus, 'Failed')
  await Promise.all([1, 2].map(() => a(url + '/pay', { result: 'success' })))
  assert.equal((await a('/state')).orders[0].history.filter((h) => h.status === 'Placed').length, 1)
  assert.equal((await b('/state')).orders.length, 0)
  await act(waiter, 'Accepted', {}, 403)
  await act(chef, 'Served', {}, 403)
  await act(chef, 'Ready to Serve', {}, 409)
  await Promise.allSettled([act(chef, 'Accepted'), act(chef, 'Accepted')])
  await act(chef, 'Preparing')
  assert.equal((await a('/state')).orders[0].history.filter((h) => h.status === 'Accepted').length, 1)
  assert(received.includes('Table ' + number + ' · Accepted'))
  assert(!foreign.some(Boolean))
  await act(chef, 'Almost Ready')
  await act(chef, 'Ready to Serve', {}, 400)
  await act(chef, 'Dish', { line: o.lines[0]._id })
  await act(chef, 'Ready to Serve')
  await act(waiter, 'Served')
  await act(waiter, 'Completed')
  assert.equal((await a(url + '/invoice')).subarray(0, 4).toString(), '%PDF')
  await a(url + '/review', { food: 5, service: 4, overall: 5, ratings: [5], comment: 'Great' }, 201)
  await a('/requests', { type: 'Water' })
  const r = (await waiter('/staff')).requests.find((r) => r.number === number)
  await waiter('/requests/' + r._id, {})
  for (const action of ['Cancelled', 'Rejected']) {
    const order = await b('/checkout', { ...body, key: randomUUID() })
    const p = '/orders/' + order._id
    await b(p + '/pay', { result: 'success' })
    const result = await (action === 'Cancelled' ? admin : chef)(p + '/action', {
      action,
      reason: 'Test',
    })
    assert.equal(result.paymentStatus, 'Refunded')
    assert.equal((await b(p + '/pay', { result: 'success' })).paymentStatus, 'Refunded')
  }
  await admin('/tables/' + table._id + '/regenerate', {})
  await a('/state', null, 401)
  await b('/scan', scan, 404)
})
test('staff revocation, café settings, assisted sessions, catalog and coupons', async () => {
  const owner = client(),
    employee = client(),
    guest = client()
  await owner.login('admin')
  const email = randomUUID() + '@brewflow.test',
    password = randomUUID()
  const account = { email, password, role: 'waiter', active: true, name: 'Service' }
  await owner('/accounts', account)
  await employee('/login', { email, password })
  const { users, cafe, tables } = await owner('/staff')
  const staff = users.find((u) => u.user.email === email)
  assert(!staff.user.password)
  await owner('/accounts', { ...account, _id: staff._id, active: false })
  await employee('/staff', null, 401)
  const table = tables.find((t) => t.number === '03')
  const settings = { ...cafe, paused: false, staffMode: true }
  await owner('/manage/settings', settings)
  await guest('/scan', { token: table.token }, 403)
  await owner('/tables/' + table._id + '/open', {})
  await guest('/scan', { token: table.token })
  const category = await owner('/manage/categories', { name: 'Test ' + randomUUID() })
  const item = await owner('/manage/items', {
    category: category._id,
    name: 'Testing espresso',
    price: 12000,
    discount: 1000,
    description: 'Coffee',
    minutes: 8,
    veg: true,
    bestseller: false,
    featured: false,
    spicy: false,
    available: true,
    extras: [],
    sizes: [],
    image: '/images/food0.webp',
  })
  const code = 'SPECIAL'
  await owner('/manage/coupons', {
    code,
    kind: 'fixed',
    value: 500,
    limit: 1,
    minimum: 10000,
    expires: new Date(Date.now() + 86400000),
    start: '',
    end: '',
    active: true,
    combo: [category.name],
  })
  const payload = { lines: [{ item: item._id, qty: 1 }], coupon: code }
  const { total } = await guest('/quote', payload)
  assert.equal(total, 11025)
  // A stale quote must not consume the final coupon on standalone MongoDB.
  await guest('/checkout', { ...payload, total: 1, key: randomUUID() }, 409)
  const checkout = { ...payload, total, key: randomUUID() }
  const [first, retry] = await Promise.all([guest('/checkout', checkout), guest('/checkout', checkout)])
  assert.equal(first._id, retry._id)
  assert.equal(first.gatewayId, retry.gatewayId)
  await guest('/quote', payload, 400)
  await owner('/items/' + item._id + '/archive', {})
  await guest('/quote', { lines: payload.lines }, 409)
  await owner('/tables/' + table._id + '/close', {})
  await guest('/state', null, 401)
  await owner('/tables/' + table._id + '/clean', {})
  await owner('/manage/settings', { ...settings, staffMode: false })
  await owner('/logout', {})
  await owner('/staff', null, 401)
})
