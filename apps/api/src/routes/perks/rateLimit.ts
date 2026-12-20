import type { Context } from 'hono'
import { createHash } from 'node:crypto'
import { TooManyRequestsError, clientIp } from '../utils'

/**
 * Rate limits of the validation API (perks S5), in memory like the chat's
 * per-IP counter: a restart clearing them is fine, they only slow guessing.
 *
 * - per IP: 60 requests a minute;
 * - per link: 30 a minute, keyed by a hash of the secret, so a leaked or
 *   guessed link is throttled before it's known to be valid.
 *
 * Fixed one-minute windows. Check and confirm both count.
 */
export const PERKS_RATE_LIMITS = { perIp: 60, perSecret: 30, windowMs: 60_000 }

/** Entries above this get their expired ones swept, so the maps stay small. */
const SWEEP_ABOVE = 10_000

const ipHits = new Map<string, { count: number; resetAt: number }>()
const secretHits = new Map<string, { count: number; resetAt: number }>()

function hit(
  hits: Map<string, { count: number; resetAt: number }>,
  key: string,
  limit: number,
  now: number
): boolean {
  if (hits.size > SWEEP_ABOVE) {
    for (const [k, entry] of hits) if (now > entry.resetAt) hits.delete(k)
  }
  const entry = hits.get(key)
  if (!entry || now > entry.resetAt) {
    hits.set(key, { count: 1, resetAt: now + PERKS_RATE_LIMITS.windowMs })
    return true
  }
  entry.count += 1
  return entry.count <= limit
}

/** Throws 429 when this IP or this link went over its limit. */
export function checkValidationRateLimit(c: Context, secret: string): void {
  const now = Date.now()
  const ip = clientIp(c)
  const ipOk = ip === 'unknown' || hit(ipHits, ip, PERKS_RATE_LIMITS.perIp, now)
  const secretKey = createHash('sha256').update(secret).digest('hex')
  const secretOk = hit(secretHits, secretKey, PERKS_RATE_LIMITS.perSecret, now)
  if (!ipOk || !secretOk) {
    throw new TooManyRequestsError(
      'Too many attempts. Wait a minute and try again.',
      { data: { reason: 'rate_limited' } }
    )
  }
}

/** Tests only. */
export function resetValidationRateLimits(): void {
  ipHits.clear()
  secretHits.clear()
}
