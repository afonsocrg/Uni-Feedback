import { generatePerkCode } from '@uni-feedback/utils'
import { and, asc, count, desc, eq, isNull, max } from 'drizzle-orm'
import { database } from '../context'
import {
  claims,
  levels,
  partnerCodes,
  partners,
  promotions,
  redemptions,
  type Claim,
  type Partner,
  type Promotion
} from '../schema'
import { getPerkPoints } from './points'
import { claimDecision, promotionLifecycle, type ClaimDecision } from './rules'

/**
 * Claiming: the student presses "Usar" and gets their code (perks D57). The
 * main metric (D13) is `claims.created_at`.
 */

/** Postgres error code of a failed query (drizzle wraps the driver's error). */
function pgErrorCode(error: unknown): string | undefined {
  const err = error as { code?: string; cause?: { code?: string } }
  return err.cause?.code ?? err.code
}

const MAX_CODE_ATTEMPTS = 5

export type ClaimResult =
  | { result: 'claimed'; claim: Claim; isNew: boolean }
  | { result: 'not_found' }
  /** The student's claim was revoked by hand (D46); no new one. */
  | { result: 'revoked' }
  | Exclude<ClaimDecision, { result: 'can_claim' } | { result: 'claimed' }>

/**
 * Claim a promotion for a student, in one transaction:
 * 1. lock the promotion row, so claims of one promotion run one at a time
 *    (the cap can't be overshot);
 * 2. an existing claim is returned as is (pressing "Usar" twice is harmless);
 * 3. `claimDecision`: lifecycle, level, cap (claims, D65), a free pool code;
 * 4. insert the claim by `code_source`: `ours` gets a new code (retried on a
 *    collision), `partner_pool` takes a free partner code (FOR UPDATE SKIP
 *    LOCKED) and links it, `partner_shared` gets nothing.
 */
export async function claimPromotion(
  userId: number,
  promotionId: number,
  now: Date = new Date()
): Promise<ClaimResult> {
  // Points need no lock: they only go up between here and the insert, and C3
  // checks claims against the points logged before them.
  const perkPoints = await getPerkPoints(userId, now)

  return database().transaction(async (tx) => {
    // Lock the promotion row first, on its own: Postgres wants an unqualified
    // name in FOR UPDATE OF, which drizzle doesn't emit for a schema's table.
    const [locked] = await tx
      .select({ id: promotions.id })
      .from(promotions)
      .where(eq(promotions.id, promotionId))
      .for('update')
    if (!locked) return { result: 'not_found' }
    const [promotion] = await tx
      .select({
        promotion: promotions,
        levelRank: levels.rank,
        levelMinPoints: levels.minPoints
      })
      .from(promotions)
      .innerJoin(levels, eq(levels.id, promotions.levelId))
      .where(eq(promotions.id, promotionId))
    if (!promotion) return { result: 'not_found' }

    const [existing] = await tx
      .select()
      .from(claims)
      .where(
        and(eq(claims.promotionId, promotionId), eq(claims.userId, userId))
      )
    if (existing) {
      return existing.revokedAt
        ? { result: 'revoked' }
        : { result: 'claimed', claim: existing, isNew: false }
    }

    const { codeSource, maxClaims } = promotion.promotion
    const [{ claimCount }] = await tx
      .select({ claimCount: count() })
      .from(claims)
      .where(eq(claims.promotionId, promotionId))

    const [freeCode] =
      codeSource === 'partner_pool'
        ? await tx
            .select({ id: partnerCodes.id })
            .from(partnerCodes)
            .where(
              and(
                eq(partnerCodes.promotionId, promotionId),
                isNull(partnerCodes.claimId)
              )
            )
            .orderBy(asc(partnerCodes.id))
            .limit(1)
            .for('update', { skipLocked: true })
        : []

    const decision = claimDecision({
      lifecycle: promotionLifecycle(promotion.promotion, now),
      student: {
        points: perkPoints.points,
        levelRank: perkPoints.level?.rank ?? null
      },
      hasClaim: false,
      promotion: {
        levelRank: promotion.levelRank,
        levelMinPoints: promotion.levelMinPoints,
        maxClaims,
        codeSource
      },
      claimCount,
      hasFreePoolCode: freeCode !== undefined
    })
    if (decision.result !== 'can_claim') {
      return decision as Exclude<
        ClaimDecision,
        { result: 'can_claim' } | { result: 'claimed' }
      >
    }

    let claim: Claim | undefined
    if (codeSource === 'ours') {
      for (let attempt = 1; !claim; attempt++) {
        try {
          // A savepoint, so a code collision doesn't abort the transaction.
          claim = await tx.transaction(async (savepoint) => {
            const [row] = await savepoint
              .insert(claims)
              .values({ promotionId, userId, code: generatePerkCode() })
              .returning()
            return row
          })
        } catch (error) {
          if (pgErrorCode(error) !== '23505' || attempt >= MAX_CODE_ATTEMPTS) {
            throw error
          }
        }
      }
    } else {
      ;[claim] = await tx
        .insert(claims)
        .values({ promotionId, userId })
        .returning()
      if (freeCode) {
        await tx
          .update(partnerCodes)
          .set({ claimId: claim.id })
          .where(eq(partnerCodes.id, freeCode.id))
      }
    }
    return { result: 'claimed', claim, isNew: true }
  })
}

export interface StudentClaim {
  claim: Claim
  promotion: Promotion
  partner: Partner
  /** What the student shows or types: our code, the partner's pool code, or
   *  the shared code. Null for a shared image (served by the API). */
  code: string | null
  redemptionCount: number
  lastRedeemedAt: Date | null
}

/**
 * A student's codes, newest first, for "Os meus códigos" and the code card.
 * Revoked claims are left out (D46). Ended promotions stay: they're the
 * student's history.
 */
export async function getStudentClaims(
  userId: number
): Promise<StudentClaim[]> {
  const redemptionStats = database()
    .select({
      claimId: redemptions.claimId,
      redemptionCount: count().as('redemption_count'),
      lastRedeemedAt: max(redemptions.createdAt).as('last_redeemed_at')
    })
    .from(redemptions)
    .groupBy(redemptions.claimId)
    .as('redemption_stats')

  const rows = await database()
    .select({
      claim: claims,
      promotion: promotions,
      partner: partners,
      partnerCode: partnerCodes.code,
      redemptionCount: redemptionStats.redemptionCount,
      lastRedeemedAt: redemptionStats.lastRedeemedAt
    })
    .from(claims)
    .innerJoin(promotions, eq(promotions.id, claims.promotionId))
    .innerJoin(partners, eq(partners.id, promotions.partnerId))
    .leftJoin(partnerCodes, eq(partnerCodes.claimId, claims.id))
    .leftJoin(redemptionStats, eq(redemptionStats.claimId, claims.id))
    .where(and(eq(claims.userId, userId), isNull(claims.revokedAt)))
    .orderBy(desc(claims.createdAt), desc(claims.id))

  return rows.map((row) => ({
    claim: row.claim,
    promotion: row.promotion,
    partner: row.partner,
    code: row.claim.code ?? row.partnerCode ?? row.promotion.sharedCode ?? null,
    redemptionCount: Number(row.redemptionCount ?? 0),
    lastRedeemedAt: row.lastRedeemedAt ? new Date(row.lastRedeemedAt) : null
  }))
}
