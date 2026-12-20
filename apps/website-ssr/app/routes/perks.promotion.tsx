import { useTranslation } from 'react-i18next'
import { data } from 'react-router'
import { PerksNotFound } from '~/components/perks/PerksNotFound'
import { loadPerksPromotion } from '~/lib/perks.server'
import { detectLang } from '~/utils/i18n-routes'
import { buildMeta, metaT } from '~/utils/meta'
import type { Route } from './+types/perks.promotion'

export function meta({ loaderData, location, matches }: Route.MetaArgs) {
  const t = metaT(location, 'perks')
  const page = loaderData?.page
  return buildMeta({
    matches,
    title: page
      ? t('meta.promotion_title', {
          title: page.promotion.title,
          partner: page.promotion.partner.name
        })
      : t('meta.not_found_title'),
    robots: 'noindex, nofollow'
  })
}

export async function loader({ params, request }: Route.LoaderArgs) {
  const page = await loadPerksPromotion(
    request,
    detectLang(new URL(request.url).pathname),
    params.partnerSlug,
    params.promotionId
  )
  if (!page) return data({ page: null }, { status: 404 })
  return { page }
}

/** `/vantagens/:parceiro/:promocao`: placeholder until step 15. */
export default function PerksPromotionPage({
  loaderData
}: Route.ComponentProps) {
  const { t } = useTranslation('perks')
  const { page } = loaderData
  if (!page) return <PerksNotFound />
  return (
    <div className="container mx-auto px-4 py-16 md:py-18">
      <h1 className="text-2xl font-semibold">{page.promotion.title}</h1>
      <p>{t('placeholder')}</p>
    </div>
  )
}
