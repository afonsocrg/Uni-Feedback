import {
  claimPromotion,
  MeicFeedbackAPIError,
  type PerkCodeCard
} from '@uni-feedback/api-client'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useRevalidator } from 'react-router'
import { toast } from 'sonner'
import {
  analytics,
  captureError,
  type PerkClaimFailure
} from '~/utils/analytics'

const REFUSALS: readonly PerkClaimFailure[] = [
  'locked',
  'revoked',
  'ended',
  'unavailable',
  'sold_out'
]

function failureReason(error: unknown): PerkClaimFailure {
  if (!(error instanceof MeicFeedbackAPIError)) return 'error'
  if (error.status === 404) return 'not_found'
  return REFUSALS.find((reason) => reason === error.data?.reason) ?? 'error'
}

/**
 * "Usar" and "Ver código" on a promotion page: both ask the claim API, which
 * answers an existing claim like a new one (D73), so the card always shows
 * the uses left as of now. A refusal (it sold out meanwhile) is a toast, and
 * the page reloads its data so the button shows the new state.
 */
export function useClaimPerk(promotionId: number, partnerSlug: string) {
  const { t } = useTranslation('perks')
  const revalidator = useRevalidator()
  const [card, setCard] = useState<PerkCodeCard | null>(null)
  const [busy, setBusy] = useState(false)

  const showCode = async () => {
    if (busy) return
    setBusy(true)
    try {
      const { card, isNew } = await claimPromotion(promotionId)
      analytics.perks.claimed({
        promotionId,
        partnerSlug,
        isNew,
        surface: 'promotion_page'
      })
      setCard(card)
    } catch (error) {
      const reason = failureReason(error)
      analytics.perks.claimFailed({ promotionId, partnerSlug, reason })
      if (reason === 'error') captureError(error, { promotionId })
      toast.error(t(`claim_failed.${reason}`))
    } finally {
      setBusy(false)
      // The button's state follows: "Ver código", "Esgotado", logged out
      void revalidator.revalidate()
    }
  }

  return { card, busy, showCode, closeCode: () => setCard(null) }
}
