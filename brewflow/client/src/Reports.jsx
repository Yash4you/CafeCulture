import React, { useState } from 'react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { money, date, time, steps, notify } from './shared'
import { avg, prep } from './Staff'
function series(rows, key, measure) {
  const map = new Map()
  for (const r of rows) map.set(key(r), (map.get(key(r)) || 0) + measure(r))
  return Array.from(map, ([label, n]) => ({ label, value: Math.round(n * 100) / 100 }))
}
function week(o) {
  const d = new Date(date(o.paidAt))
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}
export function metrics(data, today) {
  const orders = data.orders
    .filter((o) => o.paidAt && (!today || date(o.paidAt) === date(Date.now())))
    .reverse()
  const paid = orders.filter((o) => o.paymentStatus === 'Paid')
  const revenue = paid.reduce((a, o) => a + o.total, 0),
    refunds = orders.filter((o) => o.paymentStatus === 'Refunded').reduce((a, o) => a + o.total, 0)
  const lines = paid.flatMap((o) => o.lines)
  const reviews = data.reviews.filter((r) => orders.some((o) => o._id === r.order))
  const cancelled = orders.filter((o) => ['Cancelled', 'Rejected'].includes(o.status)).length
  const stats = {
    Revenue: money(revenue),
    Orders: orders.length,
    Active: paid.filter((o) => steps.indexOf(o.status) < 6).length,
    Completed: paid.filter((o) => o.status === 'Completed').length,
    Cancelled: cancelled,
    'Avg order': money(Math.round(revenue / (paid.length || 1))),
    'Avg prep (min)': avg(paid.map(prep).filter((v) => v !== null)),
    Customers: new Set(orders.map((o) => o.guest)).size,
    Occupied: data.tables.filter((t) => t.status === 'Occupied').length,
    Available: data.tables.filter((t) => t.active && t.status === 'Available').length,
    Refunds: money(refunds),
    Satisfaction: avg(reviews.map((r) => r.overall)) + ' / 5',
    'Cancellation rate': Math.round((100 * cancelled) / (orders.length || 1)) + '%',
  }
  const dishes = series(
    lines,
    (l) => l.name,
    (l) => l.qty,
  ).sort((a, b) => b.value - a.value)
  const sum = (o) => o.total / 100
  const charts = {
    'Daily revenue (INR)': series(paid, (o) => date(o.paidAt), sum),
    'Weekly revenue (INR)': series(paid, week, sum),
    'Monthly revenue (INR)': series(paid, (o) => date(o.paidAt).slice(0, 7), sum),
    'Peak hours (IST)': series(
      paid,
      (o) => new Date(+new Date(o.paidAt) + 19800000).toISOString().slice(11, 13) + 'h',
      () => 1,
    ).sort((a, b) => a.label.localeCompare(b.label)),
    'Top dishes': dishes.slice(0, 10),
    'Least ordered': data.items
      .map((i) => dishes.find((d) => d.label === i.name) || { label: i.name, value: 0 })
      .sort((a, b) => a.value - b.value)
      .slice(0, 10),
    'Category sales before tax & coupons (INR)': series(
      lines,
      (l) => l.category,
      (l) => (l.unit * l.qty) / 100,
    ),
    'Payment methods': series(
      paid,
      (o) => o.method,
      () => 1,
    ),
    'Table revenue (INR)': series(paid, (o) => o.number, sum),
    'Prep time (min)': series(
      paid.filter((o) => prep(o) != null),
      (o) => o._id.slice(-6),
      prep,
    ),
    'Overall ratings': series(
      reviews,
      (r) => r.overall + ' stars',
      () => 1,
    ),
    'Order outcomes': series(
      orders,
      (o) => o.status,
      () => 1,
    ),
  }
  return { stats, charts }
}
async function download(format, stats, charts) {
  const cols = ['Report', 'Group', 'Value'],
    rows = [
      ...Object.entries(stats).map(([k, v]) => ['Summary', k, String(v).replace('₹', 'INR ')]),
      ...Object.entries(charts).flatMap(([k, values]) => values.map((v) => [k, v.label, v.value])),
    ]
  let blob
  if (format === 'PDF') {
    const { jsPDF } = await import('jspdf'),
      { autoTable } = await import('jspdf-autotable')
    const pdf = new jsPDF()
    pdf.text('BrewFlow | Sales report', 14, 16)
    autoTable(pdf, { head: [cols], body: rows, startY: 22, headStyles: { fillColor: '#3e2723' } })
    return pdf.save('BrewFlow.pdf')
  }
  if (format === 'Excel') {
    const excel = (await import('write-excel-file/universal-single-thread')).default
    blob = await excel([cols, ...rows]).toBlob()
  } else
    blob = new Blob(
      [
        [cols, ...rows]
          .map((row) =>
            row
              .map(
                (v) =>
                  '"' +
                  String(v)
                    .replace(/^[=+@-]/, "'$&")
                    .replaceAll('"', '""') +
                  '"',
              )
              .join(','),
          )
          .join('\r\n'),
      ],
      { type: 'text/csv;charset=utf-8' },
    )
  const a = document.createElement('a')
  a.download = 'BrewFlow.' + (format === 'Excel' ? 'xlsx' : 'csv')
  a.href = URL.createObjectURL(blob)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
export default function Reports({ data, today }) {
  const { stats, charts } = metrics(data, today)
  const [metric, select] = useState(today ? 'Top dishes' : 'Daily revenue (INR)')
  return (
    <div className="stack">
      <p>{today ? 'Today · India Standard Time' : 'All paid order history · India Standard Time'}</p>
      <div className="stats">
        {Object.entries(stats).map(([k, v]) => (
          <div className="panel" key={k}>
            <p>{k}</p>
            <h3>{v}</h3>
          </div>
        ))}
      </div>
      <div className="panel stack">
        <div className="between flex-wrap gap-3">
          <select
            aria-label="Report"
            className="max-w-sm"
            value={metric}
            onChange={(e) => select(e.target.value)}
          >
            {Object.keys(charts).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <div className="row">
            {['CSV', 'Excel', 'PDF'].map((f) => (
              <button
                className="btn"
                key={f}
                onClick={() => download(f, stats, charts).catch((e) => notify(e.message))}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        {charts[metric].length ? (
          <ResponsiveContainer width="100%" height={315}>
            <BarChart data={charts[metric]}>
              <CartesianGrid vertical={false} stroke="#efe2d6" />
              <XAxis dataKey="label" fontSize={11} />
              <YAxis width={65} />
              <Tooltip />
              <Bar dataKey="value" fill="#a36036" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <p>No records yet</p>
        )}
      </div>
    </div>
  )
}
