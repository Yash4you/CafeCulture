import React, { useState } from 'react'
import {
  PanelLeft,
  Plus,
  Trash2,
  LayoutDashboard,
  Utensils,
  QrCode,
  ReceiptText,
  Users,
  TicketPercent,
  ChartColumn,
  Settings,
  Star,
  Wallet,
  ScrollText,
} from 'lucide-react'
import {
  api,
  send,
  error,
  notify,
  money,
  date,
  time,
  steps,
  link,
  short,
  details,
  Modal,
  Empty,
} from './shared'
import { TableActions, Stock } from './Staff'
import Reports from './Reports'
const pages = [
  'Overview',
  'Menu',
  'Tables',
  'Orders',
  'Staff',
  'Coupons',
  'Analytics',
  'Settings',
  'Feedback',
  'Payments',
  'Activity',
]
const icons = [
  LayoutDashboard,
  Utensils,
  QrCode,
  ReceiptText,
  Users,
  TicketPercent,
  ChartColumn,
  Settings,
  Star,
  Wallet,
  ScrollText,
]
const defaults = {
  items: {
    name: '',
    category: '',
    description: '',
    ingredients: '',
    allergens: '',
    image: '/images/food0.webp',
    price: 0,
    discount: 0,
    minutes: 10,
    veg: true,
    available: true,
    bestseller: false,
    featured: false,
    spicy: false,
    sizes: [{ name: 'Regular', price: 0 }],
    extras: [],
  },
  categories: { name: '' },
  tables: { number: '', capacity: 4 },
  coupons: {
    code: '',
    kind: 'percent',
    value: 10,
    minimum: 0,
    limit: 100,
    expires: '',
    start: '',
    end: '',
    combo: [],
    active: true,
  },
  accounts: { email: '', name: '', role: 'chef', active: true, password: '' },
  settings: {
    name: '',
    address: '',
    logo: '',
    gstin: '',
    contact: '',
    open: '00:00',
    close: '00:00',
    currency: 'INR',
    tax: 5,
    invoicePrefix: 'BF',
    notifications: true,
    staffMode: false,
    paused: false,
  },
}
const labels = {
  tax: 'Tax (%)',
  staffMode: 'Require staff to open table sessions',
  featured: 'Chef’s pick',
  combo: 'Required categories (comma separated)',
  spicy: 'Offer spice levels',
  start: 'Happy hour start (optional)',
  end: 'Happy hour end (optional)',
  veg: 'Vegetarian',
  minutes: 'Preparation minutes',
  invoicePrefix: 'Invoice prefix',
  discount: 'Discount per item',
  role: 'Staff role',
  image: 'Image path or Cloudinary URL',
  password: 'Password (10+ characters)',
  number: 'Table number',
  open: 'Opening time',
  close: 'Closing time',
  sizes: 'Sizes · extra charge (₹)',
  extras: 'Add-ons (₹)',
}
function Editor({ kind, record = {}, data, close }) {
  const [v, set] = useState(() => ({
    ...defaults[kind],
    ...record,
    ...(kind === 'accounts'
      ? { email: record.user?.email || '', active: record.user?.active ?? true }
      : {}),
    ...(record.expires ? { expires: date(record.expires) } : {}),
  }))
  const [busy, lock] = useState(false)
  const patch = (k, value) => set((old) => ({ ...old, [k]: value }))
  const selects = { role: ['chef', 'waiter', 'admin'], kind: ['percent', 'fixed'], currency: ['INR'] }
  async function save(e) {
    e.preventDefault()
    lock(true)
    const body = { ...v }
    if (!body.password) delete body.password
    if (body.expires) body.expires += 'T23:59:59+05:30'
    if (typeof body.combo === 'string')
      body.combo = body.combo
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
    if (await send(kind === 'accounts' ? '/accounts' : '/manage/' + kind, body, 'Saved')) close()
    lock(false)
  }
  async function upload(file, k) {
    if (!file) return
    lock(true)
    try {
      const form = new FormData()
      form.append('image', file)
      patch(k, (await api.post('/upload', form)).data.image)
    } catch (e) {
      notify(error(e))
    } finally {
      lock(false)
    }
  }
  function field(k) {
    const val = v[k],
      txt = labels[k] || k
    if (typeof defaults[kind][k] === 'boolean')
      return (
        <label className="row">
          <input type="checkbox" checked={!!val} onChange={(e) => patch(k, e.target.checked)} />
          {txt}
        </label>
      )
    if (['sizes', 'extras'].includes(k))
      return (
        <fieldset className="stack">
          <legend>{txt}</legend>
          {val.map((entry, i) => (
            <div className="row" key={i}>
              <input
                required
                aria-label="Option name"
                placeholder="Name"
                value={entry.name}
                onChange={(e) =>
                  patch(
                    k,
                    val.map((x, j) => (i === j ? { ...x, name: e.target.value } : x)),
                  )
                }
              />
              <input
                aria-label="Option price"
                type="number"
                min="0"
                step=".01"
                value={entry.price / 100}
                onChange={(e) =>
                  patch(
                    k,
                    val.map((x, j) => (i === j ? { ...x, price: Math.round(e.target.value * 100) } : x)),
                  )
                }
              />
              <button
                type="button"
                aria-label="Remove option"
                onClick={() =>
                  patch(
                    k,
                    val.filter((_, j) => i !== j),
                  )
                }
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn"
            onClick={() => patch(k, [...val, { name: '', price: 0 }])}
          >
            <Plus />
            Add option
          </button>
        </fieldset>
      )
    if (selects[k] || k === 'category')
      return (
        <label>
          {txt}
          <select
            value={val}
            required
            onChange={(e) => {
              patch(k, e.target.value)
              if (k === 'kind') patch('value', e.target.value === 'fixed' ? 1000 : 10)
            }}
          >
            {k === 'category' ? (
              <>
                <option value="">Select category</option>
                {data.categories.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </>
            ) : (
              selects[k].map((s) => <option key={s}>{s}</option>)
            )}
          </select>
        </label>
      )
    const monetary =
      ['price', 'discount', 'minimum'].includes(k) || (k === 'value' && v.kind === 'fixed')
    const type =
      k === 'expires'
        ? 'date'
        : ['start', 'end', 'open', 'close'].includes(k)
          ? 'time'
          : ['email', 'password'].includes(k)
            ? k
            : typeof defaults[kind][k] === 'number'
              ? 'number'
              : 'text'
    return (
      <label>
        {txt}
        {monetary ? ' (₹)' : k === 'value' ? ' (%)' : ''}
        <input
          type={type}
          required={
            ['name', 'description', 'number', 'email', 'expires', 'code', 'image'].includes(k) ||
            (k === 'password' && !v._id)
          }
          step={monetary || k === 'tax' ? '.01' : undefined}
          value={monetary ? val / 100 : (val ?? '')}
          onChange={(e) =>
            patch(
              k,
              monetary
                ? Math.round(+e.target.value * 100)
                : type === 'number'
                  ? +e.target.value
                  : e.target.value,
            )
          }
        />
        {['image', 'logo'].includes(k) && (
          <input
            aria-label="Upload image"
            type="file"
            accept="image/png,image/webp,image/jpeg"
            onChange={(e) => upload(e.target.files[0], k)}
          />
        )}
      </label>
    )
  }
  return (
    <form className="stack editor" onSubmit={save}>
      {Object.keys(defaults[kind]).map((k) => (
        <div key={k}>{field(k)}</div>
      ))}
      <button disabled={busy} className="primary">
        Save changes
      </button>
    </form>
  )
}
function History({ orders }) {
  const [search, query] = useState(''),
    [table, choose] = useState(''),
    [status, filter] = useState(''),
    [day, pick] = useState('')
  const results = orders.filter(
    (o) =>
      (!table || o.number === table) &&
      (!day || date(o.createdAt) === day) &&
      (!status || o.status === status) &&
      (o._id + ' ' + o.customer + ' ' + o.lines.map((l) => l.name).join(' '))
        .toLowerCase()
        .includes(search.toLowerCase()),
  )
  return (
    <div className="stack">
      <div className="tiles">
        <input placeholder="Search orders" value={search} onChange={(e) => query(e.target.value)} />
        <input placeholder="Table number" value={table} onChange={(e) => choose(e.target.value)} />
        <input aria-label="Order date" type="date" value={day} onChange={(e) => pick(e.target.value)} />
        <select aria-label="Order status" value={status} onChange={(e) => filter(e.target.value)}>
          <option value="">All statuses</option>
          {['Pending', ...steps, 'Rejected', 'Cancelled', 'Expired'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {!results.length && <Empty>No orders found</Empty>}
      {results.map((o) => {
        const act = (action, reason) => send('/orders/' + o._id + '/action', { action, reason })
        return (
          <details className="panel" key={o._id}>
            <summary>
              #{short(o)} · Table {o.number} · {o.status} · {o.paymentStatus} · {money(o.total)} ·{' '}
              {date(o.createdAt)}
            </summary>
            <div className="stack mt-4">
              <p>
                {o._id} · {o.customer || 'Guest'} · {o.transactionId}
              </p>
              {o.lines.map((l) => (
                <b key={l._id}>
                  {l.qty} × {l.name} · {details(l)} · {money(l.unit * l.qty)}
                </b>
              ))}
              {o.history.map((h) => (
                <p key={h._id}>
                  {time(h.at)} · {h.status} {h.message} {h.by}
                </p>
              ))}
              {o.paymentStatus === 'Paid' && steps.indexOf(o.status) < 5 && (
                <button
                  className="btn danger"
                  onClick={() => {
                    const reason = prompt('Reason to cancel and issue full refund')
                    if (reason) act('Cancelled', reason)
                  }}
                >
                  Cancel & refund
                </button>
              )}
              {o.paymentStatus === 'Refund pending' && (
                <button className="btn" onClick={() => act('Refund')}>
                  Process refund
                </button>
              )}
              {o.status === 'Pending' && (
                <button className="btn" onClick={() => act('Reconcile')}>
                  Reconcile payment
                </button>
              )}
              {o.invoiceNumber && (
                <a className="btn" href={link('/orders/' + o._id + '/invoice?staff=1')}>
                  Invoice
                </a>
              )}
            </div>
          </details>
        )
      })}
    </div>
  )
}
export default function Admin({ data }) {
  const [page, change] = useState('Overview'),
    [mini, collapse] = useState(false),
    [modal, set] = useState(null)
  const close = () => set(null)
  const edit = (kind, record, label = 'Edit') => (
    <button className="btn" onClick={() => set({ kind, record })}>
      {label}
    </button>
  )
  return (
    <div className={'admin ' + (mini ? 'mini' : '')}>
      <aside>
        <button aria-label="Toggle sidebar" onClick={() => collapse(!mini)}>
          <PanelLeft />
        </button>
        {pages.map((p, i) => {
          const Icon = icons[i]
          return (
            <button title={p} key={p} className={page === p ? 'primary' : ''} onClick={() => change(p)}>
              <Icon />
              <span>{p}</span>
            </button>
          )
        })}
      </aside>
      <main className="stack min-w-0">
        <h1>{page}</h1>
        {['Overview', 'Analytics'].includes(page) && (
          <Reports key={page} data={data} today={page === 'Overview'} />
        )}
        {page === 'Orders' && <History orders={data.orders} />}
        {page === 'Menu' && (
          <>
            <div className="row">
              {edit('items', undefined, 'Add dish')}
              {edit('categories', undefined, 'Add category')}
            </div>
            <div className="row flex-wrap">
              {data.categories.map((c) => (
                <div key={c._id}>{edit('categories', c, c.name)}</div>
              ))}
            </div>
            {data.items.map((i) => (
              <div className="panel between flex-wrap gap-3" key={i._id}>
                <div className="row">
                  <img className="thumb" src={i.image} alt="" />
                  {i.name} · {money(i.price - i.discount)}
                </div>
                <div className="row">
                  <Stock item={i} />
                  {edit('items', i)}
                  <button
                    className="btn danger"
                    aria-label="Archive"
                    onClick={() =>
                      confirm('Archive ' + i.name + '?') && send('/items/' + i._id + '/archive')
                    }
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            ))}
          </>
        )}
        {page === 'Tables' && (
          <>
            {edit('tables', undefined, 'Add table')}
            <div className="tiles">
              {data.tables.map((t) => (
                <section className="panel stack" key={t._id}>
                  <h3>
                    Table {t.number} · {t.status}
                  </h3>
                  <p>
                    {t.capacity} seats · {t.active ? 'Active' : 'Disabled'}
                  </p>
                  <img
                    className="w-36"
                    src={link('/tables/' + t._id + '/qr/png?v=' + t.generation)}
                    alt={'Table ' + t.number + ' QR'}
                  />
                  <div className="row">
                    {edit('tables', t)}
                    <a href={link('/tables/' + t._id + '/qr/png')}>PNG</a>
                    <a href={link('/tables/' + t._id + '/qr/pdf')}>Print PDF</a>
                  </div>
                  <TableActions table={t} admin />
                  {data.orders
                    .filter(
                      (o) =>
                        o.table === t._id && steps.indexOf(o.status) >= 0 && steps.indexOf(o.status) < 6,
                    )
                    .map((o) => (
                      <p key={o._id}>
                        #{short(o)} · {o.status}
                      </p>
                    ))}
                </section>
              ))}
            </div>
          </>
        )}
        {page === 'Settings' && (
          <div className="panel">
            <Editor kind="settings" record={data.cafe} data={data} close={() => change('Overview')} />
          </div>
        )}
        {page === 'Staff' && (
          <>
            {edit('accounts', undefined, 'Add employee')}
            {data.users.map((u) => (
              <div className="panel between" key={u._id}>
                <div>
                  {u.name} · {u.role}
                  <p>
                    {u.user.email} · {u.user.active ? 'Active' : 'Disabled'}
                  </p>
                </div>
                {u._id !== data.staff._id && edit('accounts', u)}
              </div>
            ))}
          </>
        )}
        {page === 'Coupons' && (
          <>
            {edit('coupons', undefined, 'New coupon')}
            {data.coupons.map((c) => (
              <div className="panel between" key={c._id}>
                <div>
                  {c.code} · {c.kind === 'fixed' ? money(c.value) : c.value + '%'}
                  <p>
                    {c.used}/{c.limit} uses · {date(c.expires)} · {c.active ? 'Active' : 'Disabled'}
                  </p>
                </div>
                {edit('coupons', c)}
              </div>
            ))}
          </>
        )}
        {page === 'Feedback' &&
          data.reviews.map((r) => (
            <div className="panel between" key={r._id}>
              <div>
                ★ {r.overall} · {r.comment}
                <p>
                  Food {r.food} · Service {r.service}
                </p>
              </div>
              <button className="btn" onClick={() => send('/reviews/' + r._id, { hidden: !r.hidden })}>
                {r.hidden ? 'Restore' : 'Hide'}
              </button>
            </div>
          ))}
        {page === 'Payments' &&
          [...data.refunds, ...data.payments].map((p) => (
            <div className="panel" key={p._id}>
              <b>
                #{p.order.slice(-6)} · {p.status} · {money(p.amount)}
              </b>
              <p>
                {p.reference || p.transactionId || p.gatewayId} · {date(p.createdAt)}
              </p>
              {p.history.map((h) => (
                <small key={h._id}>
                  {time(h.at)} {h.status} ·{' '}
                </small>
              ))}
            </div>
          ))}
        {page === 'Activity' &&
          data.logs.map((l) => (
            <div className="panel" key={l._id}>
              {date(l.createdAt)} {time(l.createdAt)} · {l.name} · {l.action} {l.target}
            </div>
          ))}
      </main>
      {modal && (
        <Modal title={modal.kind} close={close}>
          <Editor {...modal} close={close} data={data} />
        </Modal>
      )}
    </div>
  )
}
