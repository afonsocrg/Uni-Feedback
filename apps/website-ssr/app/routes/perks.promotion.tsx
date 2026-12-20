import { data } from 'react-router'
import { PerksNotFound } from '~/components/perks/PerksNotFound'
import { PerksPromotionPage as PerksPromotionPageView } from '~/components/perks/PerksPromotionPage'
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
  if (!page) return data({ page: null, now: new Date() }, { status: 404 })
  // One "now" for the server render and hydration (end dates).
  return { page, now: new Date() }
}

export default function PerksPromotionPageRoute({
  loaderData
}: Route.ComponentProps) {
  const { page, now } = loaderData
  if (!page) return <PerksNotFound />
  return <PerksPromotionPageView page={page} now={now} />
}
