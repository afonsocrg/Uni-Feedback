import { useTranslation } from 'react-i18next'
import { loadPerksList } from '~/lib/perks.server'
import { detectLang } from '~/utils/i18n-routes'
import { buildMeta, metaT } from '~/utils/meta'
import type { Route } from './+types/perks'

export function meta({ location, matches }: Route.MetaArgs) {
  const t = metaT(location, 'perks')
  return buildMeta({
    matches,
    title: t('meta.list_title'),
    description: t('meta.list_description'),
    robots: 'noindex, nofollow'
  })
}

export async function loader({ request }: Route.LoaderArgs) {
  return loadPerksList(request, detectLang(new URL(request.url).pathname))
}

/** `/vantagens`: placeholder until step 14 (list, map, filters). */
export default function PerksPage({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation('perks')
  return (
    <div className="container mx-auto px-4 py-16 md:py-18">
      <p>{t('placeholder')}</p>
      <p className="text-muted-foreground text-sm">
        {loaderData.promotions.length}
      </p>
    </div>
  )
}
