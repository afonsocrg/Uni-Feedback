import { PerksHowPage } from '~/components/perks/PerksHowPage'
import { loadPerksHow } from '~/lib/perks.server'
import { buildMeta, metaT } from '~/utils/meta'
import type { Route } from './+types/perks.how'

export function meta({ location, matches }: Route.MetaArgs) {
  const t = metaT(location, 'perks')
  return buildMeta({
    matches,
    title: t('how.meta_title'),
    description: t('how.meta_description'),
    robots: 'noindex, nofollow'
  })
}

export async function loader({ request }: Route.LoaderArgs) {
  return loadPerksHow(request)
}

export default function PerksHowRoute({ loaderData }: Route.ComponentProps) {
  return <PerksHowPage {...loaderData} />
}
