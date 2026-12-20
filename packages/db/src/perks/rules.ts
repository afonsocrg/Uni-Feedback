/**
 * Perks rules, pure: no database, no clock. Every decision the claim and redeem
 * services, the pages and the validation page make goes through here, so it is
 * written and tested once (perks D44: unit tests required). Spec: workspace
 * `prds/perks/data_model.md`, "Derived, never stored".
 */
import type { CodeSource, PromotionStatus } from '../schema/perks'

export type PromotionLifecycle =
  | 'draft'
  | 'not_started'
  | 'active'
  | 'paused'
  | 'ended'

/**
 * Where a promotion is in its life (D44). Ended (`expires_at` passed) wins over
 * any status; a promotion that hasn't started is `not_started`, paused or not.
 *
 * | State       | Listed | New claims | Redeem |
 * | draft       | no     | no         | no     |
 * | not_started | no     | no         | no     |
 * | active      | yes    | yes        | yes    |
 * | paused      | no     | no         | yes    |
 * | ended       | no     | no         | no     |
 */
export function promotionLifecycle(
  promotion: {
    status: PromotionStatus
    startsAt: Date | null
    expiresAt: Date | null
  },
  now: Date
): PromotionLifecycle {
  if (promotion.expiresAt && promotion.expiresAt <= now) return 'ended'
  if (promotion.status === 'draft') return 'draft'
  if (promotion.startsAt && promotion.startsAt > now) return 'not_started'
  return promotion.status
}

export interface LevelThreshold {
  rank: number
  minPoints: number
}

/** The highest level reached with these perk points, or null (below the first). */
export function levelFor<L extends LevelThreshold>(
  points: number,
  levels: readonly L[]
): L | null {
  let reached: L | null = null
  for (const level of levels) {
    if (level.minPoints <= points && (!reached || level.rank > reached.rank)) {
      reached = level
    }
  }
  return reached
}

/** The lowest level above the one reached with these points, or null (the top). */
export function nextLevelFor<L extends LevelThreshold>(
  points: number,
  levels: readonly L[]
): L | null {
  const currentRank = levelFor(points, levels)?.rank ?? 0
  let next: L | null = null
  for (const level of levels) {
    if (level.rank > currentRank && (!next || level.rank < next.rank)) {
      next = level
    }
  }
  return next
}

export interface ClaimFacts {
  lifecycle: PromotionLifecycle
  /** Null when nobody is logged in. */
  student: { points: number; levelRank: number | null } | null
  /** The student already has a claim on it (revoked or not). */
  hasClaim: boolean
  promotion: {
    levelRank: number
    levelMinPoints: number
    maxClaims: number | null
    codeSource: CodeSource
  }
  /** Claims of the promotion so far, every student. */
  claimCount: number
  /** partner_pool only: an unclaimed code is left in the partner's list. */
  hasFreePoolCode: boolean
}

/**
 * Whether a student can claim a promotion, and if not, why. The reason is also
 * the promotion page's button: claimed ("Ver código"), ended, sold out, log in,
 * locked ("Precisas de N pontos").
 */
export type ClaimDecision =
  | { result: 'can_claim' }
  | { result: 'claimed' }
  | { result: 'ended' }
  | { result: 'unavailable' }
  | { result: 'sold_out' }
  | { result: 'login_required' }
  | { result: 'locked'; pointsNeeded: number }

export function claimDecision(facts: ClaimFacts): ClaimDecision {
  // A student keeps their code whatever happens to the promotion after.
  if (facts.hasClaim) return { result: 'claimed' }
  if (facts.lifecycle === 'ended') return { result: 'ended' }
  if (facts.lifecycle !== 'active') return { result: 'unavailable' }

  const { maxClaims, codeSource } = facts.promotion
  if (maxClaims !== null && facts.claimCount >= maxClaims) {
    return { result: 'sold_out' }
  }
  if (codeSource === 'partner_pool' && !facts.hasFreePoolCode) {
    return { result: 'sold_out' }
  }

  if (!facts.student) return { result: 'login_required' }
  if ((facts.student.levelRank ?? 0) < facts.promotion.levelRank) {
    return {
      result: 'locked',
      pointsNeeded: Math.max(
        1,
        facts.promotion.levelMinPoints - facts.student.points
      )
    }
  }
  return { result: 'can_claim' }
}

export interface RedeemFacts {
  /** The redeemer the link's secret belongs to; null for a bad secret. */
  redeemer: { partnerId: number; revokedAt: Date | null } | null
  /** The claim with that code; null for an unknown code. */
  claim: {
    revokedAt: Date | null
    promotion: {
      partnerId: number
      codeSource: CodeSource
      status: PromotionStatus
      startsAt: Date | null
      expiresAt: Date | null
      /** As the promotion says now (D68); null = unlimited. */
      usesPerStudent: number | null
      title: string
    }
    /** Its redemptions so far, any order. */
    redemptions: readonly { createdAt: Date; redeemerLabel: string }[]
  } | null
  now: Date
}

export interface LastUse {
  at: Date
  /** The redeemer's label ('Loja Parque das Nações'). */
  where: string
}

/**
 * What the validation page answers for a code (D35, D38). A bad secret, a
 * revoked link, an unknown code, another partner's code and a code that isn't
 * ours all answer the same `invalid`, so the page leaks nothing. No cap check:
 * the cap was spent when the student claimed (D65).
 */
export type RedeemDecision =
  | { result: 'invalid' }
  | { result: 'revoked' }
  | { result: 'used_up'; lastUse: LastUse }
  | { result: 'ended' }
  | {
      result: 'valid'
      title: string
      /** This would be use number `useNumber` (aula 2 de 4). */
      useNumber: number
      usesPerStudent: number | null
      lastUse: LastUse | null
    }

export function redeemDecision(facts: RedeemFacts): RedeemDecision {
  const { redeemer, claim } = facts
  if (
    !redeemer ||
    redeemer.revokedAt ||
    !claim ||
    claim.promotion.partnerId !== redeemer.partnerId ||
    claim.promotion.codeSource !== 'ours'
  ) {
    return { result: 'invalid' }
  }
  if (claim.revokedAt) return { result: 'revoked' }

  const lastUse = claim.redemptions.reduce<LastUse | null>(
    (last, use) =>
      !last || use.createdAt > last.at
        ? { at: use.createdAt, where: use.redeemerLabel }
        : last,
    null
  )
  const { usesPerStudent } = claim.promotion
  const uses = claim.redemptions.length
  if (lastUse && usesPerStudent !== null && uses >= usesPerStudent) {
    return { result: 'used_up', lastUse }
  }

  const lifecycle = promotionLifecycle(claim.promotion, facts.now)
  if (lifecycle === 'ended') return { result: 'ended' }
  // Draft or not started: no code of it should be redeemable.
  if (lifecycle !== 'active' && lifecycle !== 'paused') {
    return { result: 'invalid' }
  }

  return {
    result: 'valid',
    title: claim.promotion.title,
    useNumber: uses + 1,
    usesPerStudent,
    lastUse
  }
}
