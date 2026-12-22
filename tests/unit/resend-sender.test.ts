import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { displayName, resendSender } from '@/server/senders/resend'
import type { OutgoingMessage } from '@/server/senders/types'

/*
 * The email service (src/server/senders/resend.ts) against a server that answers as Resend's
 * documentation says (https://resend.com/docs/api-reference/errors).
 */

interface Taken {
  method?: string
  url?: string
  headers: IncomingHttpHeaders
  body: Record<string, unknown>
}

let server: Server
let baseUrl = ''
let taken: Taken[] = []
let answer: { status: number; body: unknown; headers?: Record<string, string> } = { status: 200, body: { id: 'a1' } }

beforeAll(async () => {
  server = createServer((request, response) => {
    const parts: Buffer[] = []
    request.on('data', (part: Buffer) => parts.push(part))
    request.on('end', () => {
      taken.push({ method: request.method, url: request.url, headers: request.headers, body: JSON.parse(Buffer.concat(parts).toString() || '{}') })
      response.writeHead(answer.status, { 'Content-Type': 'application/json', ...answer.headers })
      response.end(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body))
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise((done) => server.close(done)))
beforeEach(() => {
  taken = []
  answer = { status: 200, body: { id: '49a3999c-0ce1-4ea6-ab68-afcd6dc2e794' } }
})

const message: OutgoingMessage = {
  key: '7d0f0f4e-4a55-4a5e-9a0c-1f2f3a4b5c6d',
  to: 'ananya.rao@example.in',
  subject: 'Your order SF-0418 is confirmed',
  text: 'Thank you, Ananya.',
  html: '<p>Thank you, Ananya.</p>',
  from: { name: 'Stitchford', address: 'orders@stitchford.com' },
  replyTo: 'care@stitchford.com',
}
const send = (over: Partial<OutgoingMessage> = {}) => resendSender({ apiKey: 're_test_key', baseUrl }).send({ ...message, ...over })
const refusedWith = async (status: number, name: string, words: string, headers?: Record<string, string>) => {
  answer = { status, body: { statusCode: status, name, message: words }, headers }
  return send()
}

describe('an email handed to Resend', () => {
  it('is one POST with the key, a client name, the message’s own key and both versions of the words', async () => {
    expect(await send()).toEqual({ ok: true, reference: '49a3999c-0ce1-4ea6-ab68-afcd6dc2e794' })
    expect(taken).toHaveLength(1)
    const [request] = taken
    expect(request).toMatchObject({ method: 'POST', url: '/emails' })
    expect(request!.headers).toMatchObject({ authorization: 'Bearer re_test_key', 'content-type': 'application/json', 'idempotency-key': message.key })
    expect(request!.headers['user-agent']).toBeTruthy()
    expect(request!.body).toEqual({
      from: 'Stitchford <orders@stitchford.com>',
      to: ['ananya.rao@example.in'],
      reply_to: 'care@stitchford.com',
      subject: 'Your order SF-0418 is confirmed',
      text: 'Thank you, Ananya.',
      html: '<p>Thank you, Ananya.</p>',
    })
  })

  it('writes a name with punctuation in quotes, and never lets one add an address or a line', () => {
    expect(displayName('Stitchford')).toBe('Stitchford')
    expect(displayName('Loom, Thread & Co.')).toBe('"Loom, Thread & Co."')
    expect(displayName('The “Shop”')).toBe('"The “Shop”"')
    expect(displayName('A "B" \\ C')).toBe('"A \\"B\\" \\\\ C"')
    expect(displayName('Shop <x@y.in>\r\nBcc: z@y.in')).toBe('"Shop x@y.in Bcc: z@y.in"')
  })

  it('knows the shop’s own trouble: the key and the sending domain', async () => {
    expect(await refusedWith(401, 'missing_api_key', 'Missing API key in the authorization header.')).toMatchObject({ ok: false, problem: 'setup' })
    expect(await refusedWith(400, 'validation_error', 'API key is invalid')).toMatchObject({ ok: false, problem: 'setup' })
    expect(await refusedWith(403, 'validation_error', 'The stitchford.com domain is not verified. Please, add and verify your domain.')).toEqual({
      ok: false,
      problem: 'setup',
      detail: 'The stitchford.com domain is not verified. Please, add and verify your domain.',
    })
    expect(await refusedWith(422, 'validation_error', 'Invalid `from` field. The email address needs to follow the `email@example.com` format.')).toMatchObject({ problem: 'setup' })
  })

  it('knows what is wrong with the message or its address', async () => {
    expect(await refusedWith(422, 'validation_error', 'Invalid `to` field. The email address needs to follow the `email@example.com` format.')).toMatchObject({ problem: 'address' })
    expect(await refusedWith(422, 'missing_required_field', 'Missing `subject` field.')).toMatchObject({ problem: 'refused' })
  })

  it('knows a limit and a busy service, and how long it asks to wait', async () => {
    const quota = await refusedWith(429, 'daily_quota_exceeded', 'You have reached your daily email sending quota.')
    expect(quota).toMatchObject({ problem: 'quota' })
    expect(quota).not.toHaveProperty('tooFast')
    expect(await refusedWith(429, 'monthly_quota_exceeded', 'You have reached your monthly email sending quota.')).toMatchObject({ problem: 'quota' })
    expect(await refusedWith(429, 'rate_limit_exceeded', 'Too many requests.', { 'retry-after': '120' })).toMatchObject({ problem: 'unavailable', waitSeconds: 120, tooFast: true })
    expect(await refusedWith(409, 'concurrent_idempotent_requests', 'Another request with the same key is in progress.')).toMatchObject({ problem: 'unavailable' })
    expect(await refusedWith(503, 'service_unavailable', 'The API is temporarily unavailable.')).toMatchObject({ problem: 'unavailable' })
  })

  it('takes a key already used with other words as sent: the answer to the first request was lost', async () => {
    expect(await refusedWith(409, 'invalid_idempotent_request', 'The body was modified.')).toEqual({ ok: true, reference: null })
  })

  it('is taken only by the provider’s own answer, whatever a network in between says', async () => {
    const between = { ok: false, problem: 'unavailable', detail: 'The answer was not the provider’s own.' }
    answer = { status: 200, body: '<html>Sign in to the network</html>' }
    expect(await send()).toEqual(between)
    answer = { status: 200, body: { ok: true } }
    expect(await send()).toEqual(between)
  })

  it('never throws: an answer that is not JSON, or no server at all, is an outcome', async () => {
    answer = { status: 502, body: '<html>Bad gateway</html>' }
    expect(await send()).toEqual({ ok: false, problem: 'unavailable', detail: 'The service answered with status 502.' })
    expect(await resendSender({ apiKey: 'x', baseUrl: 'http://127.0.0.1:9' }).send(message)).toEqual({ ok: false, problem: 'unavailable', detail: 'The connection failed.' })
  })
})
