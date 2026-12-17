import { defineConfig } from '@playwright/test'
import { resolve } from 'node:path'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'

const baseURL = 'http://127.0.0.1:8176'
const root = mkdtempSync(resolve(tmpdir(), 'fp-replay-'))
process.once('exit', () => rmSync(root, { recursive: true, force: true }))
const data = resolve(root, 'data')
mkdirSync(resolve(root, 'jobs', 'manifests'), { recursive: true })
for (const folder of ['', 'a', 'b', 'bundle.d']) mkdirSync(resolve(data, folder), { recursive: true })
for (const run of [
  'c.raw',
  'a.raw',
  'b.raw',
  'd.raw',
  'e.raw',
  'a/run.raw',
  'b/run.raw',
  'bundle.d/inner.raw',
  'ignore_calibrated.mzML',
])
  writeFileSync(resolve(data, run), '')
writeFileSync(resolve(data, 'reference.fasta'), '>example\nPEPTIDE\n')
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1440, height: 960 },
  },
  webServer: {
    cwd: resolve(import.meta.dirname, '..'),
    command: 'uv run --no-sync fragpipe-web --port 8176',
    url: baseURL + '/api/health',
    env: {
      FRAGPIPE_ENABLE_DOCKER_EXEC: '0',
      FRAGPIPE_LOCAL_BIN: '',
      FRAGPIPE_DATA_DIR: data,
      FRAGPIPE_DATA_ROOT: data,
      FRAGPIPE_DB_WORKSPACE: resolve(root, 'db'),
      FRAGPIPE_JOBS_DIR: resolve(root, 'jobs'),
    },
  },
})
