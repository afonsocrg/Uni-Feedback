import type { PerkCodeCard as PerkCodeCardData } from '@uni-feedback/api-client'
import { Button, cn } from '@uni-feedback/ui'
import { ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLang } from '~/hooks'
import { analytics } from '~/utils/analytics'
import { getLocalePath } from '~/utils/i18n-routes'
import { localizeShortCopy } from '~/utils/perksContent'
import { SchoolLogo } from '../common/SchoolLogo'
import { PerkEndLabel } from './PerkCard'
import { PerkCodeCard } from './PerkCodeCard'
import { codeStatus } from './codeStatus'

/**
 * "Os meus códigos" (D51, U3): every code the student got, the ones that still
 * work first. Tapping one opens its code card.
 */
export function ProfileCodesTab({
  claims,
  isError,
  onRetry
}: {
  /** Undefined while loading */
  claims: PerkCodeCardData[] | undefined
  isError: boolean
  onRetry: () => void
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()
  // The id, not the card: a refetch (uses left) updates the open card too
  const [openId, setOpenId] = useState<number | null>(null)

  const viewedRef = useRef(false)
  useEffect(() => {
    if (viewedRef.current || !claims) return
    viewedRef.current = true
    analytics.perks.codesViewed({ codeCount: claims.length })
  }, [claims])

  if (!claims) {
    return isError ? (
      <div className="space-y-3 rounded-xl border border-border bg-card p-8 text-center">
        <p>{t('codes.load_failed')}</p>
        <Button type="button" variant="outline" onClick={onRetry}>
          {t('code.retry')}
        </Button>
      </div>
    ) : (
      <div
        className="h-20 animate-pulse rounded-xl bg-muted"
        aria-hidden="true"
      />
    )
  }

  if (claims.length === 0) {
    return (
      <div className="space-y-4 rounded-xl border border-dashed border-border p-8 text-center">
        <p className="text-muted-foreground">{t('codes.empty')}</p>
        <Button asChild>
          <Link to={getLocalePath('perks', lang)}>{t('codes.see_perks')}</Link>
        </Button>
      </div>
    )
  }

  const usable = claims.filter((card) => codeStatus(card) === 'usable')
  const spent = claims.filter((card) => codeStatus(card) !== 'usable')

  return (
    <>
      <ul className="space-y-3">
        {[...usable, ...spent].map((card) => (
          <li key={card.claimId}>
            <CodeRow card={card} onOpen={() => setOpenId(card.claimId)} />
          </li>
        ))}
      </ul>
      <Link
        to={getLocalePath('perks', lang)}
        className="mt-4 inline-block text-sm font-medium text-primaryBlue underline-offset-4 hover:underline"
      >
        {t('codes.see_all_perks')}
      </Link>
      <PerkCodeCard
        card={claims.find((card) => card.claimId === openId) ?? null}
        surface="profile_codes"
        onClose={() => setOpenId(null)}
      />
    </>
  )
}

function CodeRow({
  card,
  onOpen
}: {
  card: PerkCodeCardData
  onOpen: () => void
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()
  const [now] = useState(() => new Date())
  const { partner } = card
  const promotion = localizeShortCopy(lang, card.promotion)
  const status = codeStatus(card)
  const total =
    card.usesLeft === null ? null : card.usesLeft + card.redemptionCount

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'group flex w-full items-center gap-4 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primaryBlue/40',
        status !== 'usable' && 'opacity-60'
      )}
    >
      <SchoolLogo
        logo={partner.logoUrl}
        name={partner.name}
        shortName={partner.name}
        size="md"
        decorative
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-muted-foreground">
          {partner.name}
        </span>
        <span
          lang={promotion.copyLang}
          className="block font-medium text-foreground group-hover:text-primaryBlue"
        >
          {promotion.title}
        </span>
        <span className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          {status === 'ended' && <span>{t('promotion.ended_button')}</span>}
          {status === 'used_up' && <span>{t('codes.used_up')}</span>}
          {status === 'usable' && (
            <>
              {promotion.codeSource === 'ours' &&
                total !== null &&
                total > 1 && (
                  <span>
                    {t('promotion.uses_left', { left: card.usesLeft, total })}
                  </span>
                )}
              {promotion.expiresAt && (
                <span>
                  <PerkEndLabel
                    expiresAt={new Date(promotion.expiresAt)}
                    now={now}
                  />
                </span>
              )}
            </>
          )}
        </span>
      </span>
      <ChevronRight
        className="size-5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
    </button>
  )
}
