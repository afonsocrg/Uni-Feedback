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
  users,
  type Claim,
  type CodeSource
} from '../schema'
import { getPerkPoints } from './points'
import {
  claimDecision,
  promotionLifecycle,
  type ClaimDecision,
  type PromotionLifecycle
} from './rules'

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

/** The promotion behind a `public_id` (the claim API's parameter). */
export async function findPromotionId(
  publicId: string
): Promise<number | null> {
  const [row] = await database()
    .select({ id: promotions.id })
    .from(promotions)
    .where(eq(promotions.publicId, publicId))
  return row?.id ?? null
}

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

/**
 * What a student sees for one of their claims (D40, D50): the code card on the
 * profile tab and after "Usar". Built from explicit columns, so partner fields
 * (`notify_email`, `lead_id`) and the shared image's storage key never leave.
 */
export interface CodeCard {
  claimId: number
  claimedAt: Date
  promotion: {
    /** `promotions.public_id` */
    id: string
    title: string
    badge: string
    howToRedeem: string
    /** English copy; null falls back to the Portuguese. */
    titleEn: string | null
    badgeEn: string | null
    howToRedeemEn: string | null
    expiresAt: Date | null
    lifecycle: PromotionLifecycle
    codeSource: CodeSource
  }
  partner: { slug: string; name: string; logoUrl: string }
  /**
   * What the student shows or types: our code (raw, 6 characters: the QR and
   * `formatPerkCode` for display), the partner's pool code, or the shared
   * code. Null when the promotion's code is an image.
   */
  code: string | null
  /** A shared image to show: served by `GET /perks/claims/:id/image`. */
  hasImage: boolean
  /** Booking or shop link with `{code}` filled in. */
  actionUrl: string | null
  redemptionCount: number
  lastRedeemedAt: Date | null
  /** Null: unlimited. */
  usesLeft: number | null
}

/** Fill `{code}` in an action link (URL-encoded); no code, nothing. */
export function fillActionUrl(
  actionUrl: string | null,
  code: string | null
): string | null {
  if (!actionUrl) return null
  return actionUrl.split('{code}').join(code ? encodeURIComponent(code) : '')
}

async function selectCodeCards(
  userId: number,
  claimId: number | undefined,
  now: Date
): Promise<CodeCard[]> {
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
      claimId: claims.id,
      claimedAt: claims.createdAt,
      claimCode: claims.code,
      promotionId: promotions.publicId,
      title: promotions.title,
      badge: promotions.badge,
      howToRedeem: promotions.howToRedeem,
      titleEn: promotions.titleEn,
      badgeEn: promotions.badgeEn,
      howToRedeemEn: promotions.howToRedeemEn,
      actionUrl: promotions.actionUrl,
      status: promotions.status,
      startsAt: promotions.startsAt,
      expiresAt: promotions.expiresAt,
      usesPerStudent: promotions.usesPerStudent,
      codeSource: promotions.codeSource,
      sharedCode: promotions.sharedCode,
      sharedImageKey: promotions.sharedImageKey,
      partnerSlug: partners.slug,
      partnerName: partners.name,
      partnerLogoUrl: partners.logoUrl,
      partnerCode: partnerCodes.code,
      redemptionCount: redemptionStats.redemptionCount,
      lastRedeemedAt: redemptionStats.lastRedeemedAt
    })
    .from(claims)
    .innerJoin(promotions, eq(promotions.id, claims.promotionId))
    .innerJoin(partners, eq(partners.id, promotions.partnerId))
    .leftJoin(partnerCodes, eq(partnerCodes.claimId, claims.id))
    .leftJoin(redemptionStats, eq(redemptionStats.claimId, claims.id))
    .where(
      and(
        eq(claims.userId, userId),
        isNull(claims.revokedAt),
        claimId === undefined ? undefined : eq(claims.id, claimId)
      )
    )
    .orderBy(desc(claims.createdAt), desc(claims.id))

  return rows.map((row) => {
    const code = row.claimCode ?? row.partnerCode ?? row.sharedCode ?? null
    const redemptionCount = Number(row.redemptionCount ?? 0)
    return {
      claimId: row.claimId,
      claimedAt: row.claimedAt,
      promotion: {
        id: row.promotionId,
        title: row.title,
        badge: row.badge,
        howToRedeem: row.howToRedeem,
        titleEn: row.titleEn,
        badgeEn: row.badgeEn,
        howToRedeemEn: row.howToRedeemEn,
        expiresAt: row.expiresAt,
        lifecycle: promotionLifecycle(row, now),
        codeSource: row.codeSource
      },
      partner: {
        slug: row.partnerSlug,
        name: row.partnerName,
        logoUrl: row.partnerLogoUrl
      },
      code,
      hasImage: row.sharedImageKey !== null,
      actionUrl: fillActionUrl(row.actionUrl, code),
      redemptionCount,
      lastRedeemedAt: row.lastRedeemedAt ? new Date(row.lastRedeemedAt) : null,
      usesLeft:
        row.usesPerStudent === null
          ? null
          : Math.max(0, row.usesPerStudent - redemptionCount)
    }
  })
}

/**
 * A student's codes, newest first, for "Os meus códigos". Revoked claims are
 * left out (D46). Ended promotions stay: they're the student's history.
 */
export function getStudentClaims(
  userId: number,
  now: Date = new Date()
): Promise<CodeCard[]> {
  return selectCodeCards(userId, undefined, now)
}

/** One of the student's code cards; null when it isn't theirs or was revoked. */
export async function getCodeCard(
  userId: number,
  claimId: number,
  now: Date = new Date()
): Promise<CodeCard | null> {
  const [card] = await selectCodeCards(userId, claimId, now)
  return card ?? null
}

/**
 * The private storage key of a claim's shared image (P8), only for the
 * student who holds the claim, not revoked. Null otherwise: the API answers 404.
 */
export async function getClaimImageKey(
  userId: number,
  claimId: number
): Promise<string | null> {
  const [row] = await database()
    .select({ key: promotions.sharedImageKey })
    .from(claims)
    .innerJoin(promotions, eq(promotions.id, claims.promotionId))
    .where(
      and(
        eq(claims.id, claimId),
        eq(claims.userId, userId),
        isNull(claims.revokedAt)
      )
    )
  return row?.key ?? null
}

/** What Afonso's Telegram message says about a new claim. */
export interface ClaimNotice {
  claimId: number
  claimedAt: Date
  studentId: number
  studentEmail: string
  partnerName: string
  partnerSlug: string
  promotionId: number
  promotionTitle: string
  codeSource: CodeSource
  /** Claims of the promotion so far, this one included. */
  claimCount: number
  maxClaims: number | null
}

export async function getClaimNotice(
  claimId: number
): Promise<ClaimNotice | null> {
  const [row] = await database()
    .select({
      claimId: claims.id,
      claimedAt: claims.createdAt,
      studentId: users.id,
      studentEmail: users.email,
      partnerName: partners.name,
      partnerSlug: partners.slug,
      promotionId: promotions.id,
      promotionTitle: promotions.title,
      codeSource: promotions.codeSource,
      maxClaims: promotions.maxClaims
    })
    .from(claims)
    .innerJoin(users, eq(users.id, claims.userId))
    .innerJoin(promotions, eq(promotions.id, claims.promotionId))
    .innerJoin(partners, eq(partners.id, promotions.partnerId))
    .where(eq(claims.id, claimId))
  if (!row) return null
  const [{ claimCount }] = await database()
    .select({ claimCount: count() })
    .from(claims)
    .where(eq(claims.promotionId, row.promotionId))
  return { ...row, claimCount }
}
