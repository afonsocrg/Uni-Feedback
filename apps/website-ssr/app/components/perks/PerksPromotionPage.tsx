import { ArrowLeft, Globe } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLang } from '~/hooks'
import type { PerkPromotionPage } from '~/lib/perks.server'
import { analytics } from '~/utils/analytics'
import { getPerksPartnerPath } from '~/utils/i18n-routes'
import { CampusMap } from '../common/campusMap'
import { LocalizedText } from '../common/LocalizedText'
import { SchoolLogo } from '../common/SchoolLogo'
import { PerkAction } from './PerkAction'
import { PerkEndLabel } from './PerkCard'
import { perkMapItems } from './perkMapItems'
import { perkState } from './perkState'

/**
 * `/vantagens/:parceiro/:promocao` (plan step 15, D52): the promotion's
 * badge, title, points, end and spots left; the one action by state; its
 * rules, how to use it, and where (a map of its locations, or "Online").
 * On wide screens the action sits on the right and stays in view.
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
  const { promotion, decision, student } = page
  const { partner } = promotion
  const state = perkState(decision, student)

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

  const mapItems = perkMapItems(partner, promotion.locations, lang, t)

  const action = (
    <PerkAction
      state={state}
      minPoints={promotion.minPoints}
      student={student}
      usesPerStudent={promotion.usesPerStudent}
      // Step 16: claim and open the code card.
      onUse={() => {}}
      onShowCode={() => {}}
    />
  )

  return (
    <div className="container mx-auto px-4 py-6 md:py-10">
      <div className="mx-auto max-w-5xl">
        <Link
          to={getPerksPartnerPath(lang, partner.slug)}
          className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {partner.name}
        </Link>

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <SchoolLogo
                logo={partner.logoUrl}
                name={partner.name}
                shortName={partner.name}
                size="md"
                decorative
              />
              <Link
                to={getPerksPartnerPath(lang, partner.slug)}
                className="font-medium text-muted-foreground hover:text-foreground"
              >
                {partner.name}
              </Link>
            </div>
            <span
              lang={promotion.copyLang}
              className="mt-5 inline-block rounded-md bg-primary/10 px-2.5 py-1 text-lg font-semibold text-primaryBlue"
            >
              {promotion.badge}
            </span>
            <h1
              lang={promotion.copyLang}
              className="mt-2 text-2xl font-semibold md:text-3xl"
            >
              {promotion.title}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span>{t('card.points', { count: promotion.minPoints })}</span>
              {promotion.isOnline && (
                <span className="inline-flex items-center gap-1">
                  <Globe className="size-4" aria-hidden="true" />
                  {t('card.online')}
                </span>
              )}
              {promotion.expiresAt && (
                <PerkEndLabel expiresAt={promotion.expiresAt} now={now} />
              )}
              {promotion.soldOut ? (
                <span className="font-medium text-foreground">
                  {t('card.sold_out')}
                </span>
              ) : (
                promotion.remaining !== null && (
                  <span>
                    {t('card.remaining', { count: promotion.remaining })}
                  </span>
                )
              )}
            </div>

            {/* On phones the action comes before the details */}
            <div className="mt-6 lg:hidden">{action}</div>

            <section className="mt-8">
              <h2 className="mb-2 text-lg font-semibold">
                {t('promotion.rules')}
              </h2>
              <LocalizedText text={promotion.rules} />
            </section>
            <section className="mt-8">
              <h2 className="mb-2 text-lg font-semibold">
                {t('promotion.how_to_redeem')}
              </h2>
              <LocalizedText text={promotion.howToRedeem} />
            </section>
            <section className="mt-8">
              <h2 className="mb-3 text-lg font-semibold">
                {t('promotion.where')}
              </h2>
              {mapItems.length > 0 ? (
                <CampusMap
                  items={mapItems}
                  labels={{
                    mapLabel: t('partner.map_label', { partner: partner.name }),
                    hint: t('list.map_hint'),
                    listToggle: (count) => t('list.map_list_toggle', { count })
                  }}
                />
              ) : (
                <p className="text-muted-foreground">
                  {t('promotion.online_only')}
                </p>
              )}
            </section>
          </div>

          <aside className="hidden lg:block">
            <div className="sticky top-20">{action}</div>
          </aside>
        </div>
      </div>
    </div>
  )
}
