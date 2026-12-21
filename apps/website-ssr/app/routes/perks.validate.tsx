import { PerksValidatePage } from '~/components/perks/PerksValidatePage'
import { buildMeta, metaT } from '~/utils/meta'
import type { Route } from './+types/perks.validate'

/**
 * The partner's validation page (D62): the secret is in the URL fragment,
 * which never reaches the server; the page sends it in POST bodies (D35). No
 * loader. What the root skips here (manifest, canonical, Clarity, most of
 * PostHog) is in `utils/partnerValidation.ts`.
 */
export function headers() {
  return { 'Referrer-Policy': 'no-referrer' }
}

export function meta({ location, matches }: Route.MetaArgs) {
  const t = metaT(location, 'perks')
  return buildMeta({
    matches,
    title: t('meta.validate_title'),
    robots: 'noindex, nofollow',
    extra: [
      { name: 'referrer', content: 'no-referrer' },
      // The name under the home screen icon
      { name: 'apple-mobile-web-app-title', content: t('validate.app_name') },
      { name: 'application-name', content: t('validate.app_name') }
    ]
  })
}

export default PerksValidatePage
