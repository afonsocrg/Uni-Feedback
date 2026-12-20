import type { perks } from '@uni-feedback/db'
import type { PerkState } from '~/utils/analytics'

/** The page's state as analytics and the button see it (D52, D73). */
export function perkState(
  decision: perks.ClaimDecision,
  student: perks.PromotionStudentState | null
): PerkState {
  switch (decision.result) {
    case 'login_required':
      return 'logged_out'
    case 'locked':
      return 'locked'
    case 'can_claim':
      return 'available'
    case 'claimed':
      return student?.claim?.usesLeft === 0 ? 'used_up' : 'claimed'
    case 'sold_out':
      return 'sold_out'
    case 'ended':
      return 'ended'
    case 'unavailable':
      return 'unavailable'
  }
}
