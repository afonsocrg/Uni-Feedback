import { apiGet, apiPost } from './utils'

/**
 * The student's code card (perks D40, D50), as the claim API answers it.
 * Mirrors `perks.CodeCard` in `@uni-feedback/db` with dates as JSON strings;
 * written out here because the db package's root is server-only.
 */
export type PerkCodeCard = {
  claimId: number
  claimedAt: string
  promotion: {
    /** The promotion's public id, as in its URL */
    id: string
    title: string
    badge: string
    howToRedeem: string
    /** English copy; null: show the Portuguese. */
    titleEn: string | null
    badgeEn: string | null
    howToRedeemEn: string | null
    expiresAt: string | null
    lifecycle: 'draft' | 'not_started' | 'active' | 'paused' | 'ended'
    codeSource: 'ours' | 'partner_shared' | 'partner_pool'
  }
  partner: { slug: string; name: string; logoUrl: string }
  /** Our raw 6-character code, the pool code or the shared code; null for an image. */
  code: string | null
  hasImage: boolean
  /** Booking or shop link, `{code}` filled in. */
  actionUrl: string | null
  redemptionCount: number
  lastRedeemedAt: string | null
  /** Null: unlimited. */
  usesLeft: number | null
}

/** Why the claim API refused (`MeicFeedbackAPIError.data.reason`). */
export type PerkClaimRefusal =
  | 'locked'
  | 'revoked'
  | 'ended'
  | 'unavailable'
  | 'sold_out'

export type ClaimPromotionResponse = {
  card: PerkCodeCard
  /** False when the student already had it (D73: "Ver código"). */
  isNew: boolean
}

/**
 * "Usar" / "Ver código" on a promotion page (logged in). A refusal throws a
 * `MeicFeedbackAPIError` whose `data.reason` is `locked` (with
 * `data.pointsNeeded`), `revoked`, `ended`, `unavailable` or `sold_out`.
 */
export async function claimPromotion(
  promotionId: string
): Promise<ClaimPromotionResponse> {
  return apiPost<ClaimPromotionResponse>(
    `/perks/promotions/${promotionId}/claim`
  )
}

/** The logged-in student's codes, newest first ("Os meus códigos"). */
export async function getPerkClaims(): Promise<{ claims: PerkCodeCard[] }> {
  return apiGet<{ claims: PerkCodeCard[] }>('/perks/claims')
}

/** Where the code card loads a shared image from (the API redirects). */
export function claimImagePath(claimId: number): string {
  return `/perks/claims/${claimId}/image`
}

export type PerkLastUse = {
  at: string
  /** The label of the partner link that confirmed it ("Loja Campo Grande"). */
  where: string
}

/** What the partner's validation page learns about a code (perks D35, D38). */
export type PerkCodeAnswer =
  | { result: 'invalid' }
  | { result: 'revoked' }
  | { result: 'used_up'; lastUse: PerkLastUse }
  | { result: 'ended' }
  | {
      result: 'valid'
      title: string
      /** This would be (or, once confirmed, was) use number `useNumber`. */
      useNumber: number
      /** Null: unlimited. */
      usesPerStudent: number | null
      lastUse: PerkLastUse | null
    }

/**
 * The partner's validation page: no session, so no cookies and no refresh. The
 * link's secret goes in the body, never in the URL (perks D35). Over the limit,
 * both throw a `MeicFeedbackAPIError` with status 429.
 */
export async function checkPerkCode(
  secret: string,
  code: string
): Promise<PerkCodeAnswer> {
  return apiPost<PerkCodeAnswer>(
    '/perks/validate/check',
    { secret, code },
    { requiresAuth: false }
  )
}

/** Record a use. `recorded` false: refused meanwhile, for the `result` given. */
export async function confirmPerkCode(
  secret: string,
  code: string
): Promise<PerkCodeAnswer & { recorded: boolean }> {
  return apiPost<PerkCodeAnswer & { recorded: boolean }>(
    '/perks/validate/confirm',
    { secret, code },
    { requiresAuth: false }
  )
}
