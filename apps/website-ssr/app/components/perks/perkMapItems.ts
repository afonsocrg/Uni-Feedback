import type { CampusMapItem } from '../common/campusMap'

interface MapPartner {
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
 * A partner's locations as campus-map pins, with its logo on the pin. The
 * list page adds the promotions of each location to its popup (`links`); the
 * promotion page is already on the only one that matters.
 */
export function perkMapItems(
  partner: MapPartner,
  locations: MapLocation[]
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
    logoOwner: { name: partner.name, shortName: partner.name }
  }))
}
