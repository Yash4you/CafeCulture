import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'

// A fresh ZIP has no dependencies. Use the same npm executable on Windows and Unix.
if (!existsSync('node_modules')) {
  console.log('First start: installing BrewFlow dependencies from package-lock.json…')
  const install = spawnSync(
    process.execPath,
    [process.env.npm_execpath, 'ci', '--include=dev', '--no-fund', '--no-audit'],
    { stdio: 'inherit' },
  )
  if (install.error) throw install.error
  if (install.status !== 0) process.exit(install.status ?? 1)
}
