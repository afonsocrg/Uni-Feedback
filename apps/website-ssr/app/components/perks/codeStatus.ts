import type { PerkCodeCard } from '@uni-feedback/api-client'

/**
 * Whether a student's code still works. Uses are only known for our own codes:
 * partners confirm those with us, never a shared code or a pool code. A paused
 * promotion's codes keep working.
 */
export function codeStatus(card: PerkCodeCard): 'usable' | 'used_up' | 'ended' {
  if (card.promotion.codeSource === 'ours' && card.usesLeft === 0) {
    return 'used_up'
  }
  return card.promotion.lifecycle === 'ended' ? 'ended' : 'usable'
}
