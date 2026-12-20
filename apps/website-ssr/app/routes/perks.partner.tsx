import { useTranslation } from 'react-i18next'
import { data } from 'react-router'
import { PerksNotFound } from '~/components/perks/PerksNotFound'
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
  if (!page) return data({ page: null }, { status: 404 })
  return { page }
}

/** `/vantagens/:parceiro`: placeholder until step 15. */
export default function PerksPartnerPage({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation('perks')
  const { page } = loaderData
  if (!page) return <PerksNotFound />
  return (
    <div className="container mx-auto px-4 py-16 md:py-18">
      <h1 className="text-2xl font-semibold">{page.partner.name}</h1>
      <p>{t('placeholder')}</p>
    </div>
  )
}
