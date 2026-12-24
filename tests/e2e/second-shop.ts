import { spawn, type ChildProcess } from 'node:child_process'
import { expect } from './base'

/*
 * The same build and the same database, served once more on a port of its own: a second copy of the shop, or one with
 * other settings. Its pages are the ones on the disk, which the first copy may have drawn.
 */
export async function serveShop(port: number, settings: Record<string, string> = {}): Promise<ChildProcess> {
  const shop = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], {
    env: {
      ...process.env,
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test',
      SESSION_SECRET: 'e2e-session-secret-e2e-session-secret-e2e',
      SITE_URL: `http://localhost:${port}`,
      PAYMENT_PROVIDER: 'test',
      NEXT_DIST_DIR: process.env.E2E_DIST_DIR ?? '.next-e2e',
      ...settings,
    },
    stdio: 'ignore',
  })
  await expect(async () => expect((await fetch(`http://localhost:${port}/api/health`)).ok).toBe(true)).toPass({ timeout: 40_000 })
  return shop
}

/** Stops it, and waits until its port is free again. */
export async function stopShop(shop: ChildProcess): Promise<void> {
  if (shop.exitCode !== null) return
  const gone = new Promise((resolve) => shop.once('exit', resolve))
  shop.kill()
  await gone
}
