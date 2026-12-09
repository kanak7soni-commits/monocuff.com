import 'server-only'

import type { AdminFailure } from '@/lib/admin-result'
import { db, type Tx } from '../db/client'

/**
 * Transactions for the office's changes to orders and returns. Each change locks the order first
 * (then its return, its refunds, then sizes in variant order), as the shop's order engine does, so
 * two people pressing at once queue instead of both succeeding. PostgreSQL may still give up a
 * transaction for a deadlock or a serialisation failure, which a second try resolves.
 */

/** Thrown inside a transaction to roll everything back and hand a refusal out of it. */
export class Refusal extends Error {
  constructor(readonly result: AdminFailure) {
    super(result.message)
  }
}

function retryable(error: unknown): boolean {
  const code = (error as { code?: string; cause?: { code?: string } } | null)?.code ?? (error as { cause?: { code?: string } } | null)?.cause?.code
  return code === '40P01' || code === '40001'
}

/**
 * Runs `work` in a transaction, again (up to three times) after a deadlock, and turns a thrown
 * `Refusal` into its result, with nothing kept. A refusal returned (not thrown) keeps whatever the
 * transaction wrote before it, so throw one once anything has been written.
 */
export async function transact<T>(work: (tx: Tx) => Promise<T>, attempts = 3): Promise<T | AdminFailure> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction(work)
    } catch (error) {
      if (error instanceof Refusal) return error.result
      if (attempt >= attempts || !retryable(error)) throw error
    }
  }
}
