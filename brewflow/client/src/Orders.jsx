import React, { useState, useEffect } from 'react'
import { Check, Trash2, Download, ArrowRight, Star } from 'lucide-react'
import { motion } from 'framer-motion'
import {
  useStore,
  api,
  send,
  refresh,
  error,
  money,
  link,
  details,
  notify,
  Empty,
  Qty,
  steps,
  short,
  time,
  useNow,
  Alerts,
} from './shared'
import { unit } from './shared'
async function pay(data, o, clear, result) {
  const complete = async (response) => {
    try {
      const { data: order } = await api.post('/orders/' + o._id + '/pay', response)
      if (order.paymentStatus === 'Paid') {
        localStorage.removeItem('checkout:' + data.session)
        clear()
      }
      await refresh()
    } catch (e) {
      notify(error(e))
      await refresh()
    }
  }
  await api.post('/orders/' + o._id + '/preflight')
  if (data.demo) return complete({ result })
  if (!window.Razorpay)
    await new Promise((resolve, reject) => {
      const tag = document.createElement('script')
      tag.src = 'https://checkout.razorpay.com/v1/checkout.js'
      tag.onload = resolve
      tag.onerror = () => reject(Error('Checkout unavailable. Retry from My Orders.'))
      document.head.append(tag)
    })
  const r = new window.Razorpay({
    key: data.key,
    amount: o.total,
    currency: 'INR',
    name: data.cafe.name,
    order_id: o.gatewayId,
    handler: complete,
    modal: { ondismiss: () => refresh() },
  })
  r.on('payment.failed', () => send('/orders/' + o._id + '/reconcile'))
  r.open()
}
export function Basket({ cart, quantity, open, navigate, clear, queue }) {
  const data = useStore((s) => s.data)
  const [quote, set] = useState(null),
    [issue, warn] = useState(''),
    [busy, lock] = useState(false)
  const [tip, tipping] = useState(''),
    [code, enter] = useState(''),
    [coupon, apply] = useState(''),
    [customer, name] = useState(''),
    [phone, contact] = useState('')
  const body = { lines: cart, tip: Math.round(+tip * 100), coupon }
  const fingerprint = JSON.stringify(body)
  useEffect(() => {
    let live = true
    set(null)
    warn('')
    if (cart.length)
      api
        .post('/quote', body)
        .then((r) => {
          if (live) set(r.data)
        })
        .catch((e) => {
          if (live) warn(error(e))
        })
    return () => {
      live = false
    }
  }, [fingerprint])
  async function submit(e) {
    e.preventDefault()
    if (busy || !quote) return
    lock(true)
    try {
      await queue.current
      const storage = 'checkout:' + data.session,
        prior = JSON.parse(localStorage.getItem(storage) || '{}')
      const key = prior.fingerprint === fingerprint ? prior.key : crypto.randomUUID()
      localStorage.setItem(storage, JSON.stringify({ key, fingerprint }))
      const { data: o } = await api.post('/checkout', {
        ...body,
        customer,
        phone,
        total: quote.total,
        key,
      })
      localStorage.setItem(storage, JSON.stringify({ key, fingerprint, order: o._id }))
      await refresh()
      navigate('My Orders')
      if (o.status === 'Pending' && !data.demo) await pay(data, o, clear)
      else if (o.status !== 'Pending') {
        localStorage.removeItem(storage)
        notify('This order has already been processed')
      }
    } catch (e) {
      warn(error(e))
      notify(error(e))
    } finally {
      lock(false)
    }
  }
  if (!cart.length)
    return (
      <Empty>
        Your cart is empty.
        <button className="primary mx-auto mt-4" onClick={() => navigate('Menu')}>
          Explore menu
        </button>
      </Empty>
    )
  return (
    <div className="stack">
      <p>
        Table {data.number} · {quote?.eta || '—'} min estimated
      </p>
      {cart.map((l, index) => {
        const i = data.items.find((m) => m._id === l.item)
        return (
          <div key={index} className="cartline">
            {i && <img src={i.image} alt="" />}
            <div className="grow">
              <b>{i?.name || 'Unavailable'}</b>
              <p>{details(l)}</p>
              {i && <button onClick={() => open(i, index)}>Customize</button>}
            </div>
            <div className="stack">
              <b>{i && money(unit(i, l) * l.qty)}</b>
              <Qty qty={l.qty} change={(q) => quantity(index, q)} />
            </div>
            <button aria-label="Remove" onClick={() => quantity(index, 0)}>
              <Trash2 />
            </button>
          </div>
        )
      })}
      <div className="row">
        <input
          aria-label="Coupon"
          placeholder="Coupon code"
          value={code}
          onChange={(e) => enter(e.target.value.toUpperCase())}
        />
        <button
          className="btn"
          onClick={() => {
            apply(coupon ? '' : code)
            if (coupon) enter('')
          }}
        >
          {coupon ? 'Remove' : 'Apply'}
        </button>
      </div>
      <details>
        <summary>Available offers</summary>
        {data.coupons.map((c) => (
          <button
            className="option block"
            key={c.code}
            onClick={() => {
              enter(c.code)
              apply(c.code)
            }}
          >
            {c.code} · {c.kind === 'fixed' ? money(c.value) : c.value + '%'} off above {money(c.minimum)}{' '}
            {c.start && c.start + '–' + c.end} {c.combo.join(' + ')}
          </button>
        ))}
      </details>
      <form className="stack" onSubmit={submit}>
        <div className="row">
          <label>
            Name
            <input
              value={customer}
              onChange={(e) => name(e.target.value)}
              maxLength={70}
              placeholder="Guest"
            />
          </label>
          <label>
            Phone (optional)
            <input
              type="tel"
              pattern="[+]?[0-9]{8,15}"
              value={phone}
              onChange={(e) => contact(e.target.value)}
            />
          </label>
        </div>
        <label>
          Tip (optional ₹)
          <input
            type="number"
            min="0"
            step=".01"
            max="1000"
            value={tip}
            onChange={(e) => tipping(e.target.value)}
          />
        </label>
        {issue && <p className="warning">{issue}</p>}
        {quote && (
          <div className="bill">
            {[
              ['Subtotal', quote.subtotal],
              ['Discount', -quote.discount],
              ['Tax (' + quote.taxRate + '%)', quote.tax],
              ['Tip', quote.tip],
              ['Grand total', quote.total],
            ].map(([k, v]) => (
              <div className="between" key={k}>
                {k}
                <b>{money(v)}</b>
              </div>
            ))}
          </div>
        )}
        {data.demo && <small>Demo checkout · No real money will be charged.</small>}
        <button className="primary" disabled={busy || !quote}>
          Proceed to payment <ArrowRight />
        </button>
      </form>
    </div>
  )
}
function Feedback({ o }) {
  const fields = ['Food quality', 'Service', 'Overall experience', ...o.lines.map((l) => l.name)]
  const [ratings, set] = useState(fields.map(() => 5)),
    [comment, write] = useState('')
  return (
    <details className="feedback">
      <summary>Rate your experience</summary>
      {fields.map((f, i) => (
        <div key={i} className="between">
          {f}
          <div className="row">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                aria-label={f + ' ' + n}
                onClick={() => set(ratings.map((r, j) => (i === j ? n : r)))}
              >
                <Star color="#be772b" fill={ratings[i] >= n ? '#ffbf47' : 'none'} />
              </button>
            ))}
          </div>
        </div>
      ))}
      <textarea
        aria-label="Feedback"
        placeholder="Share your feedback"
        value={comment}
        onChange={(e) => write(e.target.value)}
        maxLength={1000}
      />
      <button
        className="primary"
        onClick={() =>
          send(
            '/orders/' + o._id + '/review',
            {
              food: ratings[0],
              service: ratings[1],
              overall: ratings[2],
              ratings: ratings.slice(3),
              comment,
            },
            'Thanks for your feedback!',
          )
        }
      >
        Submit feedback
      </button>
    </details>
  )
}
const messages = [
  'Your order has been placed successfully!',
  'The chef has accepted your order.',
  'Your delicious food is being prepared.',
  'Your food is almost ready.',
  'Your order is ready and will be served shortly.',
  'Enjoy your meal!',
  'Thank you for visiting!',
]
export function Orders({ navigate, clear }) {
  const data = useStore((s) => s.data),
    now = useNow()
  const [busy, set] = useState(false)
  async function process(o, result) {
    set(true)
    try {
      await pay(
        data,
        o,
        () => {
          localStorage.removeItem('checkout:' + data.session)
          clear()
        },
        result,
      )
    } catch (e) {
      notify(error(e))
    } finally {
      set(false)
    }
  }
  return (
    <section className="orders stack">
      <div className="between">
        <h1>My Orders</h1>
        <Alerts />
      </div>
      {!data.orders.length && <Empty>No orders yet.</Empty>}
      {data.orders.map((o) => {
        const step = steps.indexOf(o.status),
          pending = o.status === 'Pending',
          failed = o.paymentStatus === 'Failed'
        return (
          <article className="panel stack" key={o._id}>
            <div className="between">
              <h2>Order #{short(o)}</h2>
              <strong>{money(o.total)}</strong>
            </div>
            <p>
              Table {o.number} · {time(o.createdAt)} · {o.paymentStatus}
            </p>
            {o.lines.map((l) => (
              <div key={l._id} className="row">
                <img className="thumb" src={l.image} alt="" />
                <div>
                  {l.qty} × {l.name}
                  <p>
                    {details(l)} {l.ready && ' · Ready'}
                  </p>
                </div>
              </div>
            ))}
            {pending ? (
              <div className="bill stack">
                <h3>{failed ? 'Payment failed' : 'Payment pending'}</h3>
                {data.demo && <small>Demo payment · No money will be charged</small>}
                <button disabled={busy} className="primary" onClick={() => process(o, 'success')}>
                  {failed ? 'Retry payment' : data.demo ? 'Complete demo payment' : 'Pay with Razorpay'}
                </button>
                {data.demo ? (
                  <button disabled={busy} className="btn" onClick={() => process(o, 'failure')}>
                    Simulate failed payment
                  </button>
                ) : (
                  <button className="btn" onClick={() => send('/orders/' + o._id + '/reconcile')}>
                    Check payment status
                  </button>
                )}
              </div>
            ) : step < 0 ? (
              <p className="warning">
                {o.status} · {o.history.at(-1).message} · {o.paymentStatus}
              </p>
            ) : (
              <>
                <motion.h3 key={step} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                  {messages[step]}
                </motion.h3>
                {step < 4 && (
                  <p>
                    Estimated remaining time · {Math.max(0, Math.ceil((new Date(o.due) - now) / 60000))}{' '}
                    min
                  </p>
                )}
                <div className="progress">
                  <motion.div animate={{ width: ((step + 1) * 100) / 7 + '%' }} />
                </div>
                <div className="timeline">
                  {steps.map((s, i) => (
                    <div className={'row ' + (i <= step ? 'done' : '')} key={s}>
                      <span>{i <= step ? <Check /> : i + 1}</span>
                      {s}
                      <small className="ml-auto">
                        {i <= step && time(o.history.find((h) => h.status === s)?.at)}
                      </small>
                    </div>
                  ))}
                </div>
                {o.history
                  .filter((h) => h.message)
                  .map((h) => (
                    <small key={h._id}>
                      {time(h.at)} · {h.message}
                    </small>
                  ))}
                {step >= 5 &&
                  (data.reviewed.includes(o._id) ? (
                    <p>Thank you for your feedback!</p>
                  ) : (
                    <Feedback o={o} />
                  ))}
              </>
            )}
            {o.invoiceNumber && (
              <a className="btn" href={link('/orders/' + o._id + '/invoice')}>
                <Download />
                Download invoice
              </a>
            )}
          </article>
        )
      })}
      <button className="primary" onClick={() => navigate('Menu')}>
        Order more food
      </button>
    </section>
  )
}
