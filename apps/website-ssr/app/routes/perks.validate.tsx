import { useTranslation } from 'react-i18next'
import { buildMeta, metaT } from '~/utils/meta'
import type { Route } from './+types/perks.validate'

/**
 * The partner's validation page (D62): the secret is in the URL fragment,
 * which never reaches the server; the page sends it in POST bodies (D35).
 * No loader. Placeholder until step 18.
 */
export function meta({ location, matches }: Route.MetaArgs) {
  const t = metaT(location, 'perks')
  return buildMeta({
    matches,
    title: t('meta.validate_title'),
    robots: 'noindex, nofollow'
  })
}

export default function PerksValidatePage() {
  const { t } = useTranslation('perks')
  return (
    <div className="container mx-auto px-4 py-16">
      <p>{t('placeholder')}</p>
    </div>
  )
}
