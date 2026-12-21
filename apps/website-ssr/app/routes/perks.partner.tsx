import { perks } from '@uni-feedback/db'
import { data, redirect } from 'react-router'
import { PerksNotFound } from '~/components/perks/PerksNotFound'
import { detectLang, getPerksPartnerListPath } from '~/utils/i18n-routes'
import { buildMeta, metaT } from '~/utils/meta'
import type { Route } from './+types/perks.partner'

/**
 * `/vantagens/:parceiro`: partners have no page (Afonso, 2026-12-21), but
 * people cut a promotion's URL short and partners link to their own address.
 * It leads to the list filtered to the partner; an unknown partner, or one
 * with nothing listed, gets the perks "not found" page (D74).
 */
export function meta({ location, matches }: Route.MetaArgs) {
  const t = metaT(location, 'perks')
  return buildMeta({
    matches,
    title: t('meta.not_found_title'),
    robots: 'noindex, nofollow'
  })
}

export async function loader({ params, request }: Route.LoaderArgs) {
  const partner = await perks.getListedPartner(params.partnerSlug)
  if (!partner) return data(null, { status: 404 })
  const lang = detectLang(new URL(request.url).pathname)
  return redirect(getPerksPartnerListPath(lang, partner.name))
}

export default PerksNotFound
