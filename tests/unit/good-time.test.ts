import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { goodTime } from '@/lib/good-time'

/*
 * What the shop asks of its database before any page (src/proxy.ts): a database that says nothing at all must not hold up
 * the pages that lie ready.
 */

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const after = <T>(ms: number, answer: T) => new Promise<T>((resolve) => setTimeout(() => resolve(answer), ms))
const silence = () => new Promise<string>(() => {})
const known = () => 'known'

/** How long this was waited for, and what for. */
async function waited(answer: Promise<string>) {
  const from = Date.now()
  const { words, at } = await answer.then((words) => ({ words, at: Date.now() }))
  return [words, at - from]
}

describe('an answer awaited for a while', () => {
  it('is the answer, however late it comes within that while, and leaves no clock running', async () => {
    const inTime = goodTime(4_000)
    const said = [waited(inTime(Promise.resolve('at once'), known)), waited(inTime(after(3_900, 'late'), known))]
    await vi.advanceTimersByTimeAsync(3_900)
    expect(await Promise.all(said)).toEqual([['at once', 0], ['late', 3_900]])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('is what was known when there is none, and nobody waits again while there is none', async () => {
    const inTime = goodTime(4_000)
    const first = waited(inTime(silence(), known))
    await vi.advanceTimersByTimeAsync(3_000)
    // A picture asked for meanwhile waits no longer than the page did.
    const second = waited(inTime(silence(), known))
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await first).toEqual(['known', 4_000])
    expect(await second).toEqual(['known', 1_000])
    const third = waited(inTime(silence(), known))
    await vi.advanceTimersByTimeAsync(0)
    expect(await third).toEqual(['known', 0])
  })

  it('is awaited anew once anything has been answered, or refused', async () => {
    const inTime = goodTime(4_000)
    void inTime(silence(), known)
    await vi.advanceTimersByTimeAsync(5_000)
    await inTime(Promise.resolve('there again'), known)
    await vi.advanceTimersByTimeAsync(0)
    const next = waited(inTime(after(2_000, 'answered'), known))
    await vi.advanceTimersByTimeAsync(2_000)
    expect(await next).toEqual(['answered', 2_000])

    void inTime(silence(), known)
    await vi.advanceTimersByTimeAsync(5_000)
    // Nobody waits for this one, whose refusal is nobody's error either.
    expect(await inTime(Promise.reject(new Error('refused')), known).catch((error: Error) => error.message)).toMatch(/known|refused/)
    const last = waited(inTime(after(1_000, 'answered'), known))
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await last).toEqual(['answered', 1_000])
  })
})
