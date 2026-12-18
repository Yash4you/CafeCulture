import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import { Table, check, origin } from './db.js'
import { id } from './checkout.js'
const rupees = (p) => 'INR ' + (p / 100).toFixed(2)
function pdf(res, file) {
  res.attachment(file + '.pdf')
  const doc = new PDFDocument({ size: 'A4', margin: 44 })
  doc.pipe(res)
  doc.font('node_modules/@fontsource/inter/files/inter-latin-400-normal.woff')
  return doc
}
async function brand(doc, branch) {
  let logo
  if (branch.logo?.startsWith('https://res.cloudinary.com/')) {
    try {
      const response = await fetch(branch.logo, { signal: AbortSignal.timeout(4000), redirect: 'error' })
      if (response.ok && Number(response.headers.get('content-length')) <= 5000000)
        logo = Buffer.from(await response.arrayBuffer())
      if (logo) doc.image(logo, 270, 40, { fit: [55, 55] })
    } catch {
      logo = null
    }
  }
  if (!logo) {
    doc.circle(298, 66, 25).fill('#3e2723')
    doc.fontSize(20).fillColor('#fff8f0').text('BF', 44, 53, { align: 'center' })
  }
  doc.fontSize(24).fillColor('#3e2723').text(branch.name, 44, 104, { align: 'center' }).moveDown(0.4)
}
export async function printQR(req, res) {
  const table = await Table.findOne({ _id: id.parse(req.params.id), cafe: req.cafe })
  check(table, 'Table missing', 404)
  const png = await QRCode.toBuffer(origin + '/menu/table/' + table.token, {
    width: 900,
    errorCorrectionLevel: 'H',
  })
  if (req.params.format === 'png') return res.attachment('Table-' + table.number + '.png').send(png)
  const doc = pdf(res, 'Table-' + table.number)
  await brand(doc, req.cafe)
  doc
    .fontSize(19)
    .text('Table No. ' + table.number, { align: 'center' })
    .image(png, 108, 190, { width: 380 })
    .fontSize(28)
    .text('Scan to Order', 44, 600, { align: 'center' })
    .end()
}
export async function invoice(o, res) {
  check(o.paidAt, 'Payment required', 403)
  const doc = pdf(res, o.invoiceNumber)
  await brand(doc, o.branch)
  doc
    .fontSize(10)
    .text(
      [o.branch.address, o.branch.contact, o.branch.gstin && 'GSTIN ' + o.branch.gstin]
        .filter(Boolean)
        .join('  •  '),
      { align: 'center' },
    )
    .moveDown(2)
  doc
    .fontSize(15)
    .text('Invoice ' + o.invoiceNumber)
    .fontSize(10)
    .text(
      'Order ' +
        o.id +
        '   /   Table ' +
        o.number +
        '   /   ' +
        o.paidAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) +
        ' IST',
    )
    .moveDown(2)
  for (const l of o.lines) {
    if (doc.y > 680) doc.addPage()
    doc
      .fontSize(12)
      .text(l.qty + ' × ' + l.name + '   @ ' + rupees(l.unit) + '      ' + rupees(l.unit * l.qty))
    doc
      .fontSize(10)
      .text([l.size, ...l.extras, l.spice].filter(Boolean).join(', '))
      .moveDown()
  }
  if (doc.y > 590) doc.addPage()
  for (const [label, p] of [
    ['Subtotal', o.subtotal],
    ['Discount', -o.discount],
    ['Tax (' + o.taxRate + '%)', o.tax],
    ['Tip', o.tip],
    ['Total paid', o.total],
  ]) {
    doc
      .fontSize(label === 'Total paid' ? 16 : 11)
      .text(label + '     ' + rupees(p), { align: 'right' })
      .moveDown(0.3)
  }
  doc
    .moveDown()
    .fontSize(10)
    .text(o.method + '   /   ' + o.transactionId + '   /   ' + o.paymentStatus)
    .end()
}
