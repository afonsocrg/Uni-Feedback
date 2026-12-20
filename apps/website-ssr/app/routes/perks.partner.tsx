import { data } from 'react-router'
import { PerksNotFound } from '~/components/perks/PerksNotFound'
import { PerksPartnerPage as PerksPartnerPageView } from '~/components/perks/PerksPartnerPage'
import { loadPerksPartner } from '~/lib/perks.server'
import { detectLang } from '~/utils/i18n-routes'
import { buildMeta, metaT } from '~/utils/meta'
import type { Route } from './+types/perks.partner'

export function meta({ loaderData, location, matches }: Route.MetaArgs) {
  const t = metaT(location, 'perks')
  const page = loaderData?.page
  return buildMeta({
    matches,
    title: page
      ? t('meta.partner_title', { partner: page.partner.name })
      : t('meta.not_found_title'),
    robots: 'noindex, nofollow'
  })
}

export async function loader({ params, request }: Route.LoaderArgs) {
  const page = await loadPerksPartner(
    params.partnerSlug,
    detectLang(new URL(request.url).pathname)
  )
  // D74: the perks "not found" page, with a real 404 status.
  if (!page) return data({ page: null, now: new Date() }, { status: 404 })
  // One "now" for the server render and hydration (end dates).
  return { page, now: new Date() }
}

export default function PerksPartnerPageRoute({
  loaderData
}: Route.ComponentProps) {
  const { page, now } = loaderData
  if (!page) return <PerksNotFound />
  return <PerksPartnerPageView page={page} now={now} />
}
