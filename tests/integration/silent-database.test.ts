import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

/*
 * A database that takes the shop's connections and says nothing: its host is stuck, or a firewall swallows the words. What
 * lies ready is shown all the same (src/lib/good-time.ts): a page or a picture waits once for four seconds, for all that the
 * shop asks of its database before it, and the next ones not at all.
 */

const open = new Set<Socket>()
let database: Server
const { DATABASE_URL } = process.env

beforeAll(async () => {
  database = createServer((shop) => void open.add(shop.on('error', () => {})))
  await new Promise<void>((ready) => database.listen(0, '127.0.0.1', ready))
  process.env.DATABASE_URL = `postgres://shop:shop@127.0.0.1:${(database.address() as AddressInfo).port}/shop`
  // The shop's modules anew, with that database.
  vi.resetModules()
  await import('./setup')
})

afterAll(async () => {
  process.env.DATABASE_URL = DATABASE_URL
  for (const shop of open) shop.destroy()
  await new Promise((done) => database.close(done))
})

it('holds up the first page for a moment, and the pictures and pages after it not at all', async () => {
  const { proxy } = await import('@/proxy')
  const seconds = async (path: string) => {
    const from = performance.now()
    const answer = await proxy(new NextRequest(`https://stitchford.com${path}`))
    expect(answer.status).toBe(200)
    return Math.round((performance.now() - from) / 1000)
  }
  expect(await seconds('/')).toBe(4)
  expect(await Promise.all(['/images/brand/icon.svg', '/men/oxford-shirts', '/products/the-oxford-shirt', '/help/returns'].map(seconds))).toEqual([0, 0, 0, 0])
})
