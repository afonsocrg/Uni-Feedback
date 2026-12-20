import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import { useLang } from '~/hooks'
import { analytics } from '~/utils/analytics'
import { getLocalePath } from '~/utils/i18n-routes'

/**
 * The perks "not found" page (D74): an unknown partner, a partner with
 * nothing listed, or a promotion that isn't available. Not the site's 404:
 * it points back to the list.
 */
export function PerksNotFound() {
  const { t } = useTranslation('perks')
  const lang = useLang()
  const { pathname } = useLocation()

  useEffect(() => {
    analytics.perks.notFoundViewed({ path: pathname })
  }, [pathname])

  return (
    <div className="container mx-auto px-4 py-16 md:py-18">
      <div className="mx-auto max-w-xl text-center">
        <h1 className="mb-6 text-2xl font-semibold md:text-3xl">
          {t('not_found.title')}
        </h1>
        <Link
          to={getLocalePath('perks', lang)}
          className="text-primary font-medium underline-offset-4 hover:underline"
        >
          {t('not_found.back')}
        </Link>
      </div>
    </div>
  )
}
