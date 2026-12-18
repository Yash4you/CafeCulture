import { test, expect } from '@playwright/test'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import fs from 'node:fs/promises'
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
async function download(page, fn) {
  const promise = page.waitForEvent('download')
  await fn()
  const file = await promise
  return fs.readFile(await file.path())
}
test('real QR, guest session, staff, offline recovery, tracking, receipts, analytics', async ({
  browser,
}) => {
  const errors = []
  async function session(route, role) {
    const page = await browser.newPage({
      viewport: role ? { width: 1360, height: 900 } : { width: 390, height: 844 },
    })
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(route)
    if (role) {
      await page.getByLabel('Email').fill(role + '@brewflow.test')
      await page.getByLabel('Password').fill('BrewDemo!24')
      await click(page, 'Sign in')
      await expect(page.getByLabel('Sign out')).toBeVisible()
    }
    return page
  }
  const admin = await session('/admin', 'admin')
  const number = 'B' + String(Date.now()).slice(-6)
  await click(admin, 'Tables')
  await click(admin, 'Add table')
  await admin.getByLabel('Table number').fill(number)
  await click(admin, 'Save changes')
  const t = admin.locator('section').filter({ hasText: 'Table ' + number })
  const png = PNG.sync.read(await download(admin, () => t.getByText('PNG').click()))
  const qr = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)
  expect(qr.data).toMatch(/menu\/table\/[a-f0-9]{64}$/)
  expect((await download(admin, () => t.getByText('Print PDF').click())).subarray(0, 4).toString()).toBe(
    '%PDF',
  )
  await click(admin, 'Overview')
  const stat = admin
    .locator('.stats .panel')
    .filter({ has: admin.getByText('Revenue', { exact: true }) })
    .locator('h3')
  const before = await stat.innerText()
  const customer = await session(qr.data)
  await expect(customer.getByText('Table No. ' + number)).toBeVisible()
  expect(await customer.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await customer.getByRole('button', { name: 'Customize Margherita Pizza' }).first().click()
  await customer.getByRole('radio', { name: /Medium/ }).check()
  await customer.getByLabel('Extra cheese').check()
  await customer.getByLabel('Cooking instructions').fill('No onions')
  await customer.getByText(/Add to cart ·/).click()
  await expect(customer.getByText(/View cart/)).toBeVisible()
  await customer.reload()
  await customer.getByText(/View cart/).click()
  await expect(customer.getByText(/No onions/)).toBeVisible()
  await customer.getByLabel('Coupon', { exact: true }).fill('BREW10')
  await click(customer, 'Apply')
  await expect(customer.getByText('₹328.86')).toBeVisible()
  await click(customer, 'Proceed to payment')
  await click(customer, 'Simulate failed payment')
  await expect(customer.getByText('Payment failed')).toBeVisible()
  const kitchen = await session('/kitchen', 'chef')
  const waiter = await session('/waiter', 'waiter')
  await click(customer, 'Retry payment')
  const ticket = kitchen.locator('.ticket').filter({ hasText: 'Table ' + number })
  await expect(ticket).toContainText('No onions')
  await expect(stat).not.toHaveText(before)
  await click(ticket, 'Accept order')
  await expect(customer.getByText(/chef has accepted/)).toBeVisible()
  await customer.context().setOffline(true)
  await click(ticket, 'Start preparing')
  await expect(ticket.getByText('Mark almost ready')).toBeVisible()
  await customer.context().setOffline(false)
  await expect(customer.getByText(/being prepared/)).toBeVisible()
  await click(ticket, 'Dish ready')
  await expect(ticket.getByText('Dish ready', { exact: true })).toHaveCount(0)
  await click(ticket, 'Mark almost ready')
  await click(ticket, 'Mark food ready')
  await expect(customer.getByText(/served shortly/)).toBeVisible()
  const served = waiter.locator('.ticket').filter({ hasText: 'Table ' + number })
  await click(served, 'Mark as served')
  await expect(customer.getByText('Enjoy your meal!')).toBeVisible()
  const pdf = await download(customer, () => customer.getByText('Download invoice').click())
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF')
  await customer.getByText('Rate your experience').click()
  await customer.getByLabel('Feedback').fill('Excellent ' + number)
  await click(customer, 'Submit feedback')
  await expect(customer.getByText('Thank you for your feedback!')).toBeVisible()
  await click(served, 'Complete order')
  await click(admin, 'Feedback')
  await expect(admin.getByText('Excellent ' + number, { exact: false })).toBeVisible()
  await click(admin, 'Analytics')
  for (const format of ['CSV', 'Excel', 'PDF'])
    expect((await download(admin, () => click(admin, format))).length).toBeGreaterThan(100)
  expect(errors).toEqual([])
})
