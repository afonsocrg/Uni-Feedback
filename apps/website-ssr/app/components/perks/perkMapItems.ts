import type { TFunction } from 'i18next'
import type { Lang } from '~/i18n/config'
import { getPerksPartnerPath } from '~/utils/i18n-routes'
import type { CampusMapItem } from '../common/campusMap'

interface MapPartner {
  slug: string
  name: string
  logoUrl: string
}

interface MapLocation {
  id: number
  name: string
  address: string
  latitude: number
  longitude: number
  notes?: { value: string } | null
}

/**
 * A partner's locations as campus-map pins: its logo on the pin, its page in
 * the popup (unless the map is on that page already). The list page, the
 * partner page and the promotion page all draw them this way.
 */
export function perkMapItems(
  partner: MapPartner,
  locations: MapLocation[],
  lang: Lang,
  t: TFunction<'perks'>,
  { linkPartner = true }: { linkPartner?: boolean } = {}
): CampusMapItem[] {
  return locations.map((location) => ({
    key: `location-${location.id}`,
    title: `${partner.name} · ${location.name}`,
    pinLabel: partner.name,
    address: location.address,
    latitude: location.latitude,
    longitude: location.longitude,
    details: location.notes?.value,
    logo: partner.logoUrl,
    logoOwner: { name: partner.name, shortName: partner.name },
    page: linkPartner
      ? {
          to: getPerksPartnerPath(lang, partner.slug),
          label: t('list.map_partner_page', { partner: partner.name })
        }
      : undefined
  }))
}
