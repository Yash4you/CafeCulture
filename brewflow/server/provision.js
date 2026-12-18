// Run once against an empty non-demo database, with secrets supplied by the operator.
import { connect, atomic, branch, env, Cafe, User, Staff, check, demo } from './db.js'
import bcrypt from 'bcrypt'
import mongoose from 'mongoose'
import { z } from 'zod'
check(!demo, 'Provision only in Razorpay mode')
const email = z.email().toLowerCase().parse(env.ADMIN_EMAIL)
const password = z.string().min(14).max(72).parse(env.ADMIN_PASSWORD)
check(Buffer.byteLength(password) <= 72, 'Use at most 72 bytes')
await connect()
try {
  await atomic(async () => {
    check(!(await branch()), 'Branch already exists')
    const cafe = await Cafe.create({
      slug: env.BRANCH || 'brewflow',
      name: 'BrewFlow',
      open: '08:00',
      close: '22:00',
      paused: true,
      staffMode: true,
      sandbox: false,
    })
    const user = await User.create({
      cafe,
      email,
      password: await bcrypt.hash(password, 12),
      active: true,
    })
    await Staff.create({ cafe, user, role: 'admin', name: 'Owner' })
  })
  console.log('Branch created with ordering paused')
} finally {
  await mongoose.disconnect()
}
