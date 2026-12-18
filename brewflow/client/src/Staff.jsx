import React, { useState, lazy } from 'react'
import { LogOut, Moon, Maximize, Sun, Check, Clock3, Bell } from 'lucide-react'
import {
  Brand,
  api,
  send,
  useStore,
  useNow,
  steps,
  details,
  short,
  refresh,
  error,
  notify,
  Empty,
  Alerts,
  time,
  date,
  Modal,
} from './shared'
const Admin = lazy(() => import('./Admin'))
export function elapsed(o, now) {
  return Math.floor((now - new Date(o.paidAt)) / 60000)
}
export function prep(o) {
  const ready = o.history.find((h) => h.status === 'Ready to Serve')
  return ready ? (new Date(ready.at) - new Date(o.paidAt)) / 60000 : null
}
export const avg = (a) =>
  a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : 0
export function Stock({ item }) {
  return (
    <button
      className={'btn ' + (!item.available ? 'danger' : '')}
      onClick={() => send('/items/' + item._id + '/availability', { available: !item.available })}
    >
      {item.available ? 'In stock' : 'Sold out'}
    </button>
  )
}
export function TableActions({ table: t, admin }) {
  function action(a) {
    if (
      ['close', 'regenerate', 'deactivate'].includes(a) &&
      !confirm(a + ' table ' + t.number + '? Guest sessions will end.')
    )
      return
    send('/tables/' + t._id + '/' + a)
  }
  return (
    <div className="row flex-wrap">
      {t.status === 'Cleaning' ? (
        <button className="btn" onClick={() => action('clean')}>
          Mark clean
        </button>
      ) : (
        <>
          {t.active && !t.opened && (
            <button className="btn" onClick={() => action('open')}>
              Open table
            </button>
          )}
          {t.status === 'Occupied' && (
            <button className="btn" onClick={() => action('close')}>
              Close visit
            </button>
          )}
        </>
      )}
      {admin && (
        <>
          <button className="btn" onClick={() => action(t.active ? 'deactivate' : 'activate')}>
            {t.active ? 'Deactivate' : 'Activate'}
          </button>
          <button className="btn" onClick={() => action('regenerate')}>
            Regenerate QR
          </button>
        </>
      )}
    </div>
  )
}
export function Ticket({ order: o, now, waiter = false }) {
  const step = steps.indexOf(o.status),
    next = steps[step + 1],
    late = step < 4 && now > new Date(o.due)
  const act = (action, fields = {}) => send('/orders/' + o._id + '/action', { action, ...fields })
  const items = useStore((s) => s.data.items)
  return (
    <article className={'panel stack ticket s' + step + (late ? ' late' : '')}>
      <div className="between">
        <h3>Table {o.number}</h3>#{short(o)}
      </div>
      <small>
        {time(o.paidAt)} · {elapsed(o, now)} min elapsed {late && '· DELAYED'}
      </small>
      {o.lines.map((l) => (
        <div key={l._id}>
          <div className="between">
            <b>
              {l.qty} × {l.name}
            </b>
            {l.ready ? (
              <Check color="green" />
            ) : (
              !waiter &&
              [2, 3].includes(step) && (
                <button className="btn" onClick={() => act('Dish', { line: l._id })}>
                  Dish ready
                </button>
              )
            )}
          </div>
          <p>{details(l)}</p>
          {!waiter && step < 4 && items.find((i) => i._id === l.item)?.available && (
            <button
              className="muted text-xs"
              onClick={() =>
                confirm('Mark ' + l.name + ' sold out?') &&
                send('/items/' + l.item + '/availability', { available: false })
              }
            >
              Report unavailable
            </button>
          )}
        </div>
      ))}
      {((waiter && [4, 5].includes(step)) || (!waiter && step < 4)) && (
        <button
          disabled={step === 3 && o.lines.some((l) => !l.ready)}
          className="primary"
          onClick={() => act(next)}
        >
          {
            [
              'Accept order',
              'Start preparing',
              'Mark almost ready',
              'Mark food ready',
              'Mark as served',
              'Complete order',
            ][step]
          }
        </button>
      )}
      {!waiter && step < 4 && (
        <div className="row">
          <button
            className="btn"
            onClick={() => {
              const minutes = Number(prompt('Remaining minutes', o.eta))
              if (minutes) act('ETA', { minutes })
            }}
          >
            <Clock3 />
            ETA · {o.eta}m
          </button>
          {step < 2 && (
            <button
              className="btn danger"
              onClick={() => {
                const reason = prompt('Reason for rejection and refund')
                if (reason) act('Rejected', { reason })
              }}
            >
              Reject
            </button>
          )}
        </div>
      )}
      {!waiter && step === 4 && (
        <button className="btn" onClick={() => act('Notify')}>
          <Bell />
          Notify waiter
        </button>
      )}
      {step >= 5 && <strong>{o.status}</strong>}
    </article>
  )
}
function Kitchen({ data, now }) {
  const [stock, set] = useState(false)
  const orders = data.orders.filter(
    (o) => o.paymentStatus === 'Paid' && (o.status !== 'Completed' || date(o.updatedAt) === date(now)),
  )
  const stats = [
    ['Pending', orders.filter((o) => o.status === 'Placed').length],
    ['Active', orders.filter((o) => steps.indexOf(o.status) < 5).length],
    ['Avg prep', avg(orders.map(prep).filter((v) => v !== null)) + ' min'],
    ['Delayed', orders.filter((o) => steps.indexOf(o.status) < 4 && new Date(o.due) < now).length],
    ['Completed today', orders.filter((o) => o.status === 'Completed').length],
  ]
  return (
    <>
      <div className="between flex-wrap gap-3">
        <h1>Kitchen display</h1>
        <div className="row">
          <button className="btn" onClick={() => set(true)}>
            Availability
          </button>
          <button
            className="btn"
            aria-label="Fullscreen"
            onClick={() =>
              document.fullscreenElement
                ? document.exitFullscreen()
                : document.documentElement
                    .requestFullscreen()
                    .catch(() => notify('Fullscreen unsupported'))
            }
          >
            <Maximize />
          </button>
        </div>
      </div>
      <div className="stats">
        {stats.map(([k, v]) => (
          <div key={k} className="panel">
            <p>{k}</p>
            <h3>{v}</h3>
          </div>
        ))}
      </div>
      <div className="board">
        {['New Orders', ...steps.slice(1, 5), 'Completed'].map((title, i) => {
          const list = orders.filter((o) => Math.min(5, steps.indexOf(o.status)) === i)
          return (
            <section key={title}>
              <h3>
                {title} · {list.length}
              </h3>
              {list.length ? (
                list.map((o) => <Ticket key={o._id} order={o} now={now} />)
              ) : (
                <Empty>No tickets</Empty>
              )}
            </section>
          )
        })}
      </div>
      {stock && (
        <Modal title="Availability" close={() => set(false)}>
          {data.items.map((i) => (
            <div className="between option" key={i._id}>
              {i.name}
              <Stock item={i} />
            </div>
          ))}
        </Modal>
      )}
    </>
  )
}
function Waiter({ data, now }) {
  const ready = data.orders.filter((o) => [4, 5].includes(steps.indexOf(o.status)))
  return (
    <div className="stack">
      <h1>Floor service</h1>
      <h2>Ready & served · {ready.length}</h2>
      <div className="tiles">
        {ready.length ? (
          ready.map((o) => <Ticket key={o._id} order={o} now={now} waiter />)
        ) : (
          <Empty>No dishes waiting</Empty>
        )}
      </div>
      <h2>Service requests · {data.requests.length}</h2>
      <div className="tiles">
        {data.requests.length ? (
          data.requests.map((r) => (
            <div key={r._id} className="panel stack">
              <h3>
                Table {r.number} · {r.type}
              </h3>
              <p>{time(r.createdAt)}</p>
              <button className="primary" onClick={() => send('/requests/' + r._id)}>
                Resolve
              </button>
            </div>
          ))
        ) : (
          <Empty>No open requests</Empty>
        )}
      </div>
      <h2>Tables</h2>
      <div className="tiles">
        {data.tables.map((t) => (
          <div className="panel stack" key={t._id}>
            <h3>
              Table {t.number} · {t.status}
            </h3>
            <TableActions table={t} />
          </div>
        ))}
      </div>
    </div>
  )
}
export default function Staff({ role }) {
  const data = useStore((s) => s.data),
    now = useNow()
  const [dark, toggle] = useState(false),
    [issue, set] = useState('')
  const expected = role === 'kitchen' ? 'chef' : role
  async function login(e) {
    e.preventDefault()
    try {
      const { data: result } = await api.post('/login', Object.fromEntries(new FormData(e.target)))
      if (result.role !== expected && result.role !== 'admin')
        return set('This account cannot access this dashboard.')
      await refresh()
    } catch (e) {
      set(error(e))
    }
  }
  if (!data || ![expected, 'admin'].includes(data.staff?.role))
    return (
      <div className="login">
        <form className="panel stack" onSubmit={login}>
          <Brand />
          <h2 className="capitalize">{role} sign in</h2>
          <label>
            Email
            <input name="email" type="email" required />
          </label>
          <label>
            Password
            <input name="password" type="password" required />
          </label>
          {issue && <p className="warning">{issue}</p>}
          <button className="primary">Sign in</button>
          <a href="/">Back to café</a>
        </form>
      </div>
    )
  return (
    <div className={'operations ' + (dark ? 'night' : '')}>
      <div className="staffHead between">
        <Brand cafe={data.cafe} />
        <div className="row flex-wrap">
          <b>{time(now)} IST</b>
          <Alerts />
          {role === 'kitchen' && (
            <button aria-label="Switch theme" className="btn" onClick={() => toggle(!dark)}>
              {dark ? <Sun /> : <Moon />}
            </button>
          )}
          <button
            className="btn"
            aria-label="Sign out"
            onClick={async () => {
              await api.post('/logout')
              location.reload()
            }}
          >
            <LogOut />
          </button>
        </div>
      </div>
      {role === 'admin' ? (
        <Admin data={data} />
      ) : role === 'kitchen' ? (
        <Kitchen data={data} now={now} />
      ) : (
        <Waiter data={data} now={now} />
      )}
    </div>
  )
}
