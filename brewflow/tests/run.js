import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import mongoose from 'mongoose'
const database = 'brewflow_test_' + randomUUID().replaceAll('-', '')
const uri = 'mongodb://127.0.0.1:27017/' + database + '?directConnection=true'
const base = 'http://localhost:4100'
const env = {
  ...process.env,
  NODE_ENV: 'test',
  PAYMENTS: 'demo',
  MONGODB_URI: uri,
  CLIENT_ORIGIN: base,
  TEST_URL: base,
  PORT: '4100',
  BRANCH: 'integration',
  JWT_SECRET: randomUUID() + randomUUID(),
  VAPID_PUBLIC_KEY: '',
  CLOUDINARY_URL: '',
}
const run = (...args) => spawn(process.execPath, args, { env, stdio: 'inherit' })
async function check(...args) {
  const [code] = await once(run(...args), 'exit')
  if (code !== 0) throw Error('Failed ' + args.join(' '))
}
if (await fetch(base + '/api/health').catch(() => null)) throw Error('Port 4100 in use')
await check('server/seed.js')
const server = run('server/index.js')
try {
  for (let i = 0; i < 100; i++) {
    if ((await fetch(base + '/api/health').catch(() => null))?.ok) break
    if (server.exitCode !== null || i === 99) throw Error('Test server failed to start')
    await wait(250)
  }
  if (process.argv[2] !== 'browser') await check('--test', 'tests/api.test.js', 'tests/gateway.test.js')
  if (process.argv[2] !== 'api') await check('node_modules/@playwright/test/cli.js', 'test')
} finally {
  server.kill()
  const db = await mongoose.createConnection(uri).asPromise()
  if (db.name === database) await db.dropDatabase()
  await db.close()
}
