import type { perks } from '@uni-feedback/db'
import type { PerkState } from '~/utils/analytics'

/**
 * The page's state as analytics and the button see it (D52, D73). A student's
 * code outlives the promotion, but no longer works once it ended: then the
 * page says so, like the code card ("used up" still comes first there too).
 */
export function perkState(
  decision: perks.ClaimDecision,
  student: perks.PromotionStudentState | null,
  lifecycle: perks.PromotionLifecycle
): PerkState {
  switch (decision.result) {
    case 'login_required':
      return 'logged_out'
    case 'locked':
      return 'locked'
    case 'can_claim':
      return 'available'
    case 'claimed':
      if (student?.claim?.usesLeft === 0) return 'used_up'
      return lifecycle === 'ended' ? 'ended' : 'claimed'
    case 'sold_out':
      return 'sold_out'
    case 'ended':
      return 'ended'
    case 'unavailable':
      return 'unavailable'
  }
}
