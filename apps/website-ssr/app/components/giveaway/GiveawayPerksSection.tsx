import { Button } from '@uni-feedback/ui'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { SchoolLogo } from '~/components/common/SchoolLogo'
import { useLang } from '~/hooks'
import type { PerkCard } from '~/lib/perks.server'
import { analytics } from '~/utils/analytics'
import { getLocalePath, getPerksPromotionPath } from '~/utils/i18n-routes'

/**
 * The partners and what they offer (perks U5), the visibility promised to
 * them. Its own section and wording: perks are not prizes, and nobody should
 * think they need to win to get one.
 */
export function GiveawayPerksSection({ perks }: { perks: PerkCard[] }) {
  const { t } = useTranslation('legal')
  const lang = useLang()

  return (
    <section className="bg-muted/30 py-16 md:py-24">
      <div className="container mx-auto max-w-4xl px-4 text-center">
        <h2 className="mb-4 font-heading text-3xl font-semibold tracking-tight md:text-4xl">
          {t('giveaway_page.perks_title')}
        </h2>
        <p className="mx-auto mb-10 max-w-2xl text-lg text-muted-foreground">
          {t('giveaway_page.perks_subtitle')}
        </p>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 md:gap-4">
          {perks.map((perk, index) => (
            <li key={perk.id}>
              <Link
                to={getPerksPromotionPath(lang, perk.partner.slug, perk.id)}
                onClick={() =>
                  analytics.perks.cardClicked({
                    promotionId: perk.id,
                    partnerSlug: perk.partner.slug,
                    position: index,
                    from: 'giveaway',
                    soldOut: perk.soldOut
                  })
                }
                className="flex h-full flex-col items-center gap-2 rounded-xl border bg-card p-4 transition-colors hover:border-primaryBlue/40"
              >
                <SchoolLogo
                  logo={perk.partner.logoUrl}
                  name={perk.partner.name}
                  shortName={perk.partner.name}
                  size="lg"
                  decorative
                />
                <span className="text-sm text-muted-foreground">
                  {perk.partner.name}
                </span>
                <span
                  lang={perk.copyLang}
                  className="mt-auto rounded-md bg-primary/10 px-2 py-0.5 text-sm font-semibold text-primaryBlue"
                >
                  {perk.badge}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <Button asChild variant="outline" size="lg" className="mt-8">
          <Link
            to={getLocalePath('perks', lang)}
            onClick={() =>
              analytics.perks.entryPointClicked({ source: 'giveaway' })
            }
          >
            {t('giveaway_page.perks_see_all')}
          </Link>
        </Button>
      </div>
    </section>
  )
}
