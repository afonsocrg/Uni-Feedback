import { ArrowLeft, ExternalLink } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLang } from '~/hooks'
import type { PerkPartnerPage } from '~/lib/perks.server'
import { analytics } from '~/utils/analytics'
import { getLocalePath } from '~/utils/i18n-routes'
import { CampusMap } from '../common/campusMap'
import { SchoolLogo } from '../common/SchoolLogo'
import { PerkCard } from './PerkCard'
import { perkMapItems } from './perkMapItems'

/**
 * `/vantagens/:parceiro` (plan step 15, D52): the partner (logo, name, its
 * site), its listed promotions as cards, and its locations on a map. What
 * partners link to and students share.
 */
export function PerksPartnerPage({
  page,
  now
}: {
  page: PerkPartnerPage
  now: Date
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()
  const { partner, locations, promotions } = page

  const viewedRef = useRef(false)
  useEffect(() => {
    if (viewedRef.current) return
    viewedRef.current = true
    analytics.perks.partnerViewed({
      partnerSlug: partner.slug,
      promotionCount: promotions.length
    })
  }, [partner.slug, promotions.length])

  const mapItems = perkMapItems(partner, locations, lang, t, {
    linkPartner: false
  })

  return (
    <div className="container mx-auto px-4 py-6 md:py-10">
      <div className="mx-auto max-w-5xl">
        <Link
          to={getLocalePath('perks', lang)}
          className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t('partner.back')}
        </Link>

        <div className="flex items-center gap-4">
          <SchoolLogo
            logo={partner.logoUrl}
            name={partner.name}
            shortName={partner.name}
            size="lg"
            decorative
          />
          <div>
            <h1 className="text-2xl font-semibold md:text-3xl">
              {partner.name}
            </h1>
            {partner.website && (
              <a
                href={partner.website}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-primaryBlue underline-offset-4 hover:underline"
              >
                {t('partner.website')}
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>

        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold">
            {t('partner.promotions')}
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2">
            {promotions.map((card, position) => (
              <li key={card.id} className="flex">
                <PerkCard
                  card={card}
                  now={now}
                  onClick={() =>
                    analytics.perks.cardClicked({
                      promotionId: card.id,
                      partnerSlug: partner.slug,
                      position,
                      from: 'partner',
                      soldOut: card.soldOut
                    })
                  }
                />
              </li>
            ))}
          </ul>
        </section>

        {mapItems.length > 0 && (
          <section className="mt-10">
            <h2 className="mb-3 text-lg font-semibold">{t('partner.where')}</h2>
            <CampusMap
              items={mapItems}
              labels={{
                mapLabel: t('partner.map_label', { partner: partner.name }),
                hint: t('list.map_hint'),
                listToggle: (count) => t('list.map_list_toggle', { count })
              }}
            />
          </section>
        )}
      </div>
    </div>
  )
}
