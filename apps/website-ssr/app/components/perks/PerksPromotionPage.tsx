import { Button, cn } from '@uni-feedback/ui'
import {
  ArrowLeft,
  Clock,
  ExternalLink,
  Globe,
  Ticket,
  Unlock
} from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLang } from '~/hooks'
import type { PerkPromotionPage } from '~/lib/perks.server'
import { analytics } from '~/utils/analytics'
import { getLocalePath } from '~/utils/i18n-routes'
import { CampusMap } from '../common/campusMap'
import { LocalizedText } from '../common/LocalizedText'
import { SchoolLogo } from '../common/SchoolLogo'
import { PerkAction } from './PerkAction'
import { PerkCard, PerkEndLabel } from './PerkCard'
import { PerkCodeCard } from './PerkCodeCard'
import { perkMapItems } from './perkMapItems'
import { perkState } from './perkState'
import { useClaimPerk } from './useClaimPerk'

/** One fact under the title: points, end, codes left. */
function Fact({
  icon: Icon,
  strong = false,
  children
}: {
  icon: React.ComponentType<{ className?: string }>
  strong?: boolean
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5',
        strong && 'font-medium text-foreground'
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      {children}
    </span>
  )
}

/** A part of the page's body: "Condições", "Como usar", "Onde". */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-xl font-semibold">{title}</h2>
      {children}
    </section>
  )
}

/**
 * `/vantagens/:parceiro/:promocao` (plan step 15, D52; layout by Afonso,
 * 2026-12-21, 22): one column. The partner's logo, and beside it the badge
 * above the title, the partner and its site, and the facts (points, end,
 * vouchers left). Then how to use it, with the action; the conditions; where.
 * Other perks close the page.
 */
export function PerksPromotionPage({
  page,
  now
}: {
  page: PerkPromotionPage
  now: Date
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()
  const { promotion, decision, student, related } = page
  const { partner } = promotion
  const ended = promotion.lifecycle === 'ended'
  const state = perkState(decision, student, promotion.lifecycle)

  // D33: one event per page view, with the state the student found it in.
  const openedRef = useRef(false)
  useEffect(() => {
    if (openedRef.current) return
    openedRef.current = true
    analytics.perks.opened({
      promotionId: promotion.id,
      partnerSlug: partner.slug,
      threshold: promotion.minPoints,
      state
    })
  }, [promotion.id, promotion.minPoints, partner.slug, state])

  const mapItems = perkMapItems(partner, promotion.locations)
  const { card, busy, showCode, closeCode } = useClaimPerk(
    promotion.id,
    partner.slug
  )

  return (
    <div className="container mx-auto px-4 py-6 md:py-10">
      <PerkCodeCard card={card} surface="promotion_page" onClose={closeCode} />
      <div className="mx-auto max-w-3xl">
        <Link
          to={getLocalePath('perks', lang)}
          className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t('promotion.back')}
        </Link>

        <div className="flex gap-4 md:gap-6">
          <SchoolLogo
            logo={partner.logoUrl}
            name={partner.name}
            shortName={partner.name}
            size="lg"
            decorative
            className="size-20 p-1.5 md:size-32 md:p-2"
          />
          <div className="min-w-0">
            <span
              lang={promotion.copyLang}
              className="mb-1.5 inline-block rounded-md bg-primary/10 px-2 py-0.5 text-sm font-semibold text-primaryBlue md:text-base"
            >
              {promotion.badge}
            </span>
            <h1
              lang={promotion.copyLang}
              className="text-2xl font-semibold text-balance md:text-3xl"
            >
              {promotion.title}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span className="font-medium">{partner.name}</span>
              {partner.website && (
                <a
                  href={partner.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground hover:underline"
                >
                  {t('promotion.website')}
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              )}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <Fact icon={Unlock}>
                {t('promotion.unlocks_at', { count: promotion.minPoints })}
              </Fact>
              {promotion.isOnline && (
                <Fact icon={Globe}>{t('card.online')}</Fact>
              )}
              {ended ? (
                <Fact icon={Clock} strong>
                  {t('promotion.ended_button')}
                </Fact>
              ) : (
                promotion.expiresAt && (
                  <Fact icon={Clock}>
                    <PerkEndLabel expiresAt={promotion.expiresAt} now={now} />
                  </Fact>
                )
              )}
              {ended ? null : promotion.soldOut ? (
                <Fact icon={Ticket} strong>
                  {t('card.sold_out')}
                </Fact>
              ) : (
                promotion.remaining !== null && (
                  <Fact icon={Ticket}>
                    {t('card.remaining', { count: promotion.remaining })}
                  </Fact>
                )
              )}
            </div>
          </div>
        </div>

        <div className="mt-10 space-y-10">
          {/* How to use it, then whether the student can, and the button
              (Afonso, 2026-12-22) */}
          <Part title={t('promotion.how_to_redeem')}>
            <LocalizedText text={promotion.howToRedeem} />
            <div className="mt-4">
              <PerkAction
                state={state}
                minPoints={promotion.minPoints}
                student={student}
                usesPerStudent={promotion.usesPerStudent}
                onShowCode={showCode}
                busy={busy}
              />
            </div>
          </Part>
          <Part title={t('promotion.rules')}>
            <LocalizedText text={promotion.rules} />
          </Part>
          <Part title={t('promotion.where')}>
            {mapItems.length > 0 ? (
              // The addresses fold under the map: beside it, one card next
              // to a big map looked lost (Afonso, 2026-12-21)
              <CampusMap
                items={mapItems}
                listCollapsed
                labels={{
                  mapLabel: t('promotion.map_label', { partner: partner.name }),
                  hint: t('list.map_hint'),
                  listToggle: (count) => t('list.map_list_toggle', { count })
                }}
              />
            ) : (
              <p className="text-muted-foreground">
                {t('promotion.online_only')}
              </p>
            )}
          </Part>
        </div>

        {related.length > 0 && (
          <section className="mt-12 border-t border-border pt-8">
            <h2 className="mb-4 text-xl font-semibold">
              {t('promotion.related')}
            </h2>
            {/* Phones: three, one under the other. Wider: the first two side
                by side; three in a row wrapped every line and made the cards
                too tall (Afonso, 2026-12-22). */}
            <ul className="grid gap-4 sm:grid-cols-2">
              {related.map((other, position) => (
                <li
                  key={other.id}
                  className={cn('flex', position >= 2 && 'sm:hidden')}
                >
                  <PerkCard
                    card={other}
                    now={now}
                    onClick={() =>
                      analytics.perks.cardClicked({
                        promotionId: other.id,
                        partnerSlug: other.partner.slug,
                        position,
                        from: 'related',
                        soldOut: other.soldOut
                      })
                    }
                  />
                </li>
              ))}
            </ul>
            <div className="mt-4 text-center">
              <Button asChild variant="link">
                <Link to={getLocalePath('perks', lang)}>
                  {t('promotion.see_all')}
                </Link>
              </Button>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
