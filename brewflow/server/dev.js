// Local development only. Start both servers after the database is ready.
import 'dotenv/config'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { createConnection } from 'node:net'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { createServer } from 'vite'
import { demo, env, prod, uri } from './db.js'
import { start } from './index.js'

function installedMongo() {
  // The Windows Community installer does not always add mongod.exe to PATH.
  if (process.platform === 'win32') {
    const root = join(env.ProgramFiles || 'C:\\Program Files', 'MongoDB', 'Server')
    if (existsSync(root)) {
      const versions = readdirSync(root).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      for (const version of versions) {
        const binary = join(root, version, 'bin', 'mongod.exe')
        if (existsSync(binary)) return binary
      }
    }
  }
  return 'mongod'
}

function listening() {
  return new Promise((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port: 27017 })
    function finish(ok) {
      socket.destroy()
      resolve(ok)
    }
    socket.setTimeout(1000, () => finish(false))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

async function ensureMongo() {
  if (!demo || env.MONGODB_URI || (await listening())) return
  const dbPath = resolve('.data', 'mongodb')
  mkdirSync(dbPath, { recursive: true })
  const binary = installedMongo()
  const child = spawn(
    binary,
    [
      '--dbpath',
      dbPath,
      '--bind_ip',
      '127.0.0.1',
      '--port',
      '27017',
      '--logpath',
      resolve('.data', 'mongod.log'),
      '--logappend',
    ],
    { stdio: 'inherit', windowsHide: true },
  )
  let failure
  child.once('error', (error) => {
    failure =
      error.code === 'ENOENT'
        ? 'Install MongoDB Community Server (mongod), or start the MongoDB service, then run npm run dev again.'
        : error.message
  })
  // Only stop the process that this launcher owns. Never stop a system service.
  const stop = () => {
    if (child.pid && child.exitCode === null && !child.killed) child.kill('SIGTERM')
  }
  process.once('exit', stop)
  process.once('SIGTERM', () => process.exit(0))
  process.once('SIGINT', () => process.exit(0))
  for (let attempt = 0; attempt < 120; attempt++) {
    if (failure) throw Error(failure)
    if (child.exitCode !== null) throw Error('Local MongoDB stopped. Check .data/mongod.log.')
    if (await listening()) {
      console.log('Started local MongoDB. Data folder:', dbPath)
      return
    }
    await wait(250)
  }
  throw Error('MongoDB startup timed out. Check .data/mongod.log.')
}

try {
  if (prod) throw Error('Use npm start for production.')
  await ensureMongo()
  const localDemo = /^mongodb:\/\/(127\.0\.0\.1|localhost)(:27017)?\/brewflow_demo(\?|$)/i.test(uri)
  await start({ initializeDemo: localDemo })
  const vite = await createServer({
    root: 'client',
    configLoader: 'native',
    server: { strictPort: true },
  })
  await vite.listen()
  vite.printUrls()
} catch (error) {
  const message =
    error.name === 'MongooseServerSelectionError'
      ? 'Cannot reach MongoDB. Start the MongoDB service or check MONGODB_URI in .env.'
      : error.message
  console.error('BrewFlow startup failed:', message)
  process.exit(1)
}
