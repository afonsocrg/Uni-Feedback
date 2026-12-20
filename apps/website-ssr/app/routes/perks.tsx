import { PerksListPage } from '~/components/perks/PerksListPage'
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
  const data = await loadPerksList(
    request,
    detectLang(new URL(request.url).pathname)
  )
  // One "now" for the server render and hydration, so "Acaba em 3 dias" and
  // the "A acabar" filter agree on both sides.
  return { ...data, now: new Date() }
}

export default function PerksPage({ loaderData }: Route.ComponentProps) {
  return (
    <PerksListPage
      promotions={loaderData.promotions}
      categories={loaderData.categories}
      firstMinPoints={loaderData.levels[0]?.minPoints ?? null}
      student={loaderData.student}
      now={loaderData.now}
    />
  )
}
