import { normalizePerkCode } from '@uni-feedback/utils'
import { createHash, randomBytes } from 'crypto'
import { and, count, eq, lte } from 'drizzle-orm'
import { database } from '../context'
import {
  claims,
  partners,
  promotions,
  redeemers,
  redemptions,
  users
} from '../schema'
import { redeemDecision, type RedeemDecision, type RedeemFacts } from './rules'

/**
 * Redeeming: a partner checks a student's code on `/vantagens/validar#<secret>`
 * and confirms a use (perks D35, D38, D62). The secret names the redeemer (a
 * store or person) and never reaches a server log: it travels in POST bodies.
 */

/**
 * A new redeemer secret: 16 random bytes (128 bits), base64url (22
 * characters). Shown once, in the partner's link; only its hash is stored.
 */
export function createRedeemerSecret(): string {
  return randomBytes(16).toString('base64url')
}

/**
 * The stored form of a secret. A plain SHA-256 is enough: the secret has 128
 * random bits, so there is nothing to brute-force, and the hash can be indexed
 * and looked up directly.
 */
export function hashRedeemerSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex')
}

type Db = Pick<ReturnType<typeof database>, 'select'>

/** Everything `redeemDecision` needs, read in one place for check and confirm. */
async function loadRedeemFacts(
  db: Db,
  secret: string,
  codeInput: string,
  now: Date,
  lockClaim: boolean
): Promise<{
  facts: RedeemFacts
  redeemerId: number | null
  claimId: number | null
}> {
  const [redeemer] = secret
    ? await db
        .select({
          id: redeemers.id,
          partnerId: redeemers.partnerId,
          revokedAt: redeemers.revokedAt
        })
        .from(redeemers)
        .where(eq(redeemers.secretHash, hashRedeemerSecret(secret)))
    : []
  const code = normalizePerkCode(codeInput)
  // Don't even look the code up for a bad link: every answer is "invalid".
  if (!redeemer || !code) {
    return {
      facts: { redeemer: redeemer ?? null, claim: null, now },
      redeemerId: redeemer?.id ?? null,
      claimId: null
    }
  }

  const claimQuery = db
    .select({
      id: claims.id,
      revokedAt: claims.revokedAt,
      promotionId: claims.promotionId
    })
    .from(claims)
    .where(eq(claims.code, code))
  const [claim] = lockClaim ? await claimQuery.for('update') : await claimQuery
  if (!claim) {
    return {
      facts: { redeemer, claim: null, now },
      redeemerId: redeemer.id,
      claimId: null
    }
  }

  const [[promotion], uses] = await Promise.all([
    db
      .select({
        partnerId: promotions.partnerId,
        codeSource: promotions.codeSource,
        status: promotions.status,
        startsAt: promotions.startsAt,
        expiresAt: promotions.expiresAt,
        usesPerStudent: promotions.usesPerStudent,
        title: promotions.title
      })
      .from(promotions)
      .where(eq(promotions.id, claim.promotionId)),
    db
      .select({
        createdAt: redemptions.createdAt,
        redeemerLabel: redeemers.label
      })
      .from(redemptions)
      .innerJoin(redeemers, eq(redeemers.id, redemptions.redeemerId))
      .where(eq(redemptions.claimId, claim.id))
  ])

  return {
    facts: {
      redeemer,
      claim: { revokedAt: claim.revokedAt, promotion, redemptions: uses },
      now
    },
    redeemerId: redeemer.id,
    claimId: claim.id
  }
}

export type RedeemCheck = RedeemDecision & {
  /** For the failed-check logs (C9); null for a bad or unknown secret. */
  redeemerId: number | null
}

/** Check a code without recording anything: the page's first step. */
export async function checkCode(
  secret: string,
  code: string,
  now: Date = new Date()
): Promise<RedeemCheck> {
  const { facts, redeemerId } = await loadRedeemFacts(
    database(),
    secret,
    code,
    now,
    false
  )
  return { ...redeemDecision(facts), redeemerId }
}

export type RedeemConfirmation = RedeemCheck & {
  /** True only when this call recorded the use. */
  recorded: boolean
  /** The redemption this call recorded; null when it recorded nothing. */
  redemptionId: number | null
}

/**
 * Confirm a use (D38): in one transaction, lock the claim, re-run every check
 * and insert the redemption. Two confirms of one code at once run one after
 * the other: the second answers "Já foi usado", never an error.
 */
export async function confirmRedemption(
  secret: string,
  code: string,
  now: Date = new Date()
): Promise<RedeemConfirmation> {
  return database().transaction(async (tx) => {
    const { facts, redeemerId, claimId } = await loadRedeemFacts(
      tx,
      secret,
      code,
      now,
      true
    )
    const decision = redeemDecision(facts)
    if (
      decision.result !== 'valid' ||
      redeemerId === null ||
      claimId === null
    ) {
      return { ...decision, redeemerId, recorded: false, redemptionId: null }
    }
    const [redemption] = await tx
      .insert(redemptions)
      .values({ claimId, redeemerId, createdAt: now })
      .returning({ id: redemptions.id })
    return {
      ...decision,
      redeemerId,
      recorded: true,
      redemptionId: redemption.id
    }
  })
}

/**
 * What a redemption's notifications say: the partner's email (D34) and
 * Afonso's Telegram message.
 */
export interface RedemptionNotice {
  redemptionId: number
  /** Null: the partner gets no email (D34: temporary, one address). */
  notifyEmail: string | null
  partnerName: string
  partnerSlug: string
  promotionTitle: string
  /** Our 6-character code, raw. */
  code: string
  redeemerLabel: string
  redeemedAt: Date
  studentId: number
  studentEmail: string
  /** This was use number `useNumber` of `usesPerStudent` (null: unlimited). */
  useNumber: number
  usesPerStudent: number | null
}

/** A redemption's notice; null when it doesn't exist (or isn't one of our codes). */
export async function getRedemptionNotice(
  redemptionId: number
): Promise<RedemptionNotice | null> {
  const [row] = await database()
    .select({
      notifyEmail: partners.notifyEmail,
      partnerName: partners.name,
      partnerSlug: partners.slug,
      promotionTitle: promotions.title,
      usesPerStudent: promotions.usesPerStudent,
      claimId: claims.id,
      code: claims.code,
      redeemerLabel: redeemers.label,
      redeemedAt: redemptions.createdAt,
      studentId: users.id,
      studentEmail: users.email
    })
    .from(redemptions)
    .innerJoin(claims, eq(claims.id, redemptions.claimId))
    .innerJoin(users, eq(users.id, claims.userId))
    .innerJoin(promotions, eq(promotions.id, claims.promotionId))
    .innerJoin(partners, eq(partners.id, promotions.partnerId))
    .innerJoin(redeemers, eq(redeemers.id, redemptions.redeemerId))
    .where(eq(redemptions.id, redemptionId))
  if (!row?.code) return null
  const [{ useNumber }] = await database()
    .select({ useNumber: count() })
    .from(redemptions)
    .where(
      and(
        eq(redemptions.claimId, row.claimId),
        lte(redemptions.id, redemptionId)
      )
    )
  return {
    redemptionId,
    notifyEmail: row.notifyEmail,
    partnerName: row.partnerName,
    partnerSlug: row.partnerSlug,
    promotionTitle: row.promotionTitle,
    code: row.code,
    redeemerLabel: row.redeemerLabel,
    redeemedAt: row.redeemedAt,
    studentId: row.studentId,
    studentEmail: row.studentEmail,
    useNumber,
    usesPerStudent: row.usesPerStudent
  }
}
