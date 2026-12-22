import { Button, cn } from '@uni-feedback/ui'
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  MapPin,
  Navigation,
  X
} from 'lucide-react'
import type { Map as MapLibreMap, Marker, Popup } from 'maplibre-gl'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { useLang } from '~/hooks'
import { getAssetUrl } from '~/utils/assets'
import { SchoolLogo } from '../SchoolLogo'
import { applyPalette, readPalette } from './campusMapStyle'

/**
 * Campuses as a list beside a map (the map first on phones), wherever a page shows
 * where something is taught: the university page (every faculty's campuses),
 * the faculty hub and the degree page.
 *
 * With several pins, nothing is selected at first and the map shows them all;
 * picking a campus in the list, or its pin, zooms in and opens a popup on its
 * pin (address with a copy button, "Como chegar" to Google Maps directions, its official site).
 * Closing the popup (its X, a click on the map, Escape) or picking the same
 * row again lets go of the campus but leaves the map where it is; "Ver todos"
 * zooms back out. With one spot on the map, it is selected, popup open, from
 * the start. If the map fails to load, the same card shows under it.
 *
 * The map is MapLibre over OpenFreeMap's vector tiles (free, no key, no usage
 * limits), restyled from the design tokens in `campusMapStyle.ts` so it follows
 * the theme. Tried before (2026-10-24): Leaflet + OpenStreetMap raster tiles
 * (busy, ugly in dark mode) and Google's keyless embed (one place at a time).
 * MapLibre is imported only once the map nears the viewport; the list and
 * addresses are server-rendered either way.
 *
 * An item with a `page` links to it from its popup ("Ver página da FCUL"):
 * the university page passes its faculty's, so someone exploring the map can
 * go straight to the faculty instead of scrolling back up to its card.
 *
 * `listCollapsed` folds the list away under the map ("Ver moradas dos 13
 * campi"), for the university page, where the faculties are already listed
 * above it. The list stays in the page (search engines, keyboard users).
 * `listHidden` drops it altogether, for a page about one place (a perk):
 * its popup already has the address, and what people want is directions.
 *
 * Items at the same spot (ISCTE's three schools) share one pin. An item
 * without coordinates is listed with its address and no pin.
 *
 * An item with a `logo` shows it instead of the dot, on its pin and in the
 * list, so a school is recognised at a glance. Only the university page passes
 * one: there every pin is a different faculty. On a faculty's own pages every
 * campus would carry the same logo, so they keep the dot.
 */

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'

export interface CampusMapItem {
  key: string
  /** The list's heading for it: "IST · Alameda" on a university page */
  title: string
  /** The short label on its pin: "IST", or the campus name */
  pinLabel: string
  address: string | null
  latitude: number | null
  longitude: number | null
  /**
   * Extra lines under the address in the list (contacts, degree count). Plain
   * text: the list item is a button, so no links in here; `website` is
   * shown in its popup on the map.
   */
  details?: ReactNode
  /** Its official site */
  website?: string | null
  /** Its page on Uni Feedback, linked first in its popup */
  page?: { to: string; label: string }
  /** Several things here, each with its page (a partner's promotions) */
  links?: { to: string; label: string; onClick?: () => void }[]
  /** The school's square logo (a CDN path), shown instead of the dot */
  logo?: string | null
  /** Who the logo belongs to, for its initials when it has no image */
  logoOwner?: { name: string; shortName: string }
}

const hasPin = (item: CampusMapItem) =>
  item.latitude !== null && item.longitude !== null

const positionKey = (item: CampusMapItem) =>
  `${item.latitude!.toFixed(4)},${item.longitude!.toFixed(4)}`

/** Google Maps' route there, from wherever the student is */
const routeUrl = (item: CampusMapItem) =>
  `https://www.google.com/maps/dir/?api=1&destination=${item.latitude},${item.longitude}`

interface CampusCallbacks {
  /** "Como chegar" (Google Maps directions) clicked, for analytics */
  onDirections?: (item: CampusMapItem) => void
  /** Its official site clicked, for analytics */
  onWebsite?: (item: CampusMapItem) => void
  /** Its address copied to the clipboard, for analytics */
  onCopyAddress?: (item: CampusMapItem) => void
  /** Its `page` link clicked, for analytics */
  onPage?: (item: CampusMapItem) => void
}

/**
 * Wording for a map of something other than campuses (the perks page's
 * partner locations). Each one replaces the campus default.
 */
export interface CampusMapLabels {
  /** The map's accessible name ("Mapa dos campi") */
  mapLabel?: string
  /** Under the map, before anything is picked ("Escolhe um campus...") */
  hint?: string
  /** The folded list's toggle ("Ver as moradas dos 13 campi") */
  listToggle?: (count: number) => string
}

export function CampusMap({
  items,
  onSelect,
  listCollapsed = false,
  listHidden = false,
  onListToggle,
  labels,
  tall = false,
  startBounds,
  ...callbacks
}: {
  items: CampusMapItem[]
  labels?: CampusMapLabels
  /** A taller map, for a page where the map is the main view (perks) */
  tall?: boolean
  /**
   * The area shown at first and on "Ver todos", as [[west, south], [east,
   * north]], in place of every pin: the perks map opens on Lisbon, and a
   * student zooms out for Porto.
   */
  startBounds?: [[number, number], [number, number]]
  /** A campus picked in the list or on the map, for analytics */
  onSelect?: (item: CampusMapItem, surface: 'list' | 'pin') => void
  /** Fold the list away under the map (only when there is a map) */
  listCollapsed?: boolean
  /** Show only the map, no list (only when there is a map) */
  listHidden?: boolean
  /** The folded list opened or closed, for analytics */
  onListToggle?: (open: boolean) => void
} & CampusCallbacks) {
  const { t } = useTranslation()
  const pinned = items.filter(hasPin)
  // One spot on the map (one campus, or ISCTE's schools in one building):
  // nothing to choose between, so it starts selected and "Ver todos" is moot
  const single = new Set(pinned.map(positionKey)).size === 1
  const [activeKey, setActiveKey] = useState<string | null>(
    single ? pinned[0].key : null
  )
  const active = items.find((i) => i.key === activeKey) ?? null
  // Whether the map shows every pin; false once it zoomed in on one, even
  // after letting go of it, until "Ver todos"
  const [overview, setOverview] = useState(!single)
  const [mapFailed, setMapFailed] = useState(false)

  const select = (item: CampusMapItem, surface: 'list' | 'pin') => {
    setActiveKey(item.key)
    setOverview(false)
    onSelect?.(item, surface)
  }
  const deselect = () => setActiveKey(null)
  const showAll = () => {
    setActiveKey(null)
    setOverview(true)
  }

  useEffect(() => {
    if (!activeKey) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActiveKey(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [activeKey])

  // Folding only makes sense with a map to look at instead
  const folded = listCollapsed && pinned.length > 0

  if (items.length === 0) return null

  const list = (
    // Capped and scrolling beside the map; folded, it can run long
    <ul
      className={cn(
        'space-y-1',
        !folded && 'md:max-h-[26rem] md:overflow-y-auto'
      )}
    >
      {items.map((item) => {
        const hasItemPin = hasPin(item)
        const selected = activeKey === item.key
        return (
          <li key={item.key}>
            <button
              type="button"
              onClick={() => (selected ? deselect() : select(item, 'list'))}
              disabled={!hasItemPin}
              aria-pressed={selected}
              className={cn(
                'flex w-full items-start gap-2 rounded-md px-2 py-2 text-left transition-colors',
                hasItemPin && 'hover:bg-muted',
                selected && 'bg-muted'
              )}
            >
              {item.logoOwner ? (
                <SchoolLogo
                  logo={item.logo ?? null}
                  name={item.logoOwner.name}
                  shortName={item.logoOwner.shortName}
                  size="sm"
                  className="size-7 rounded-md text-[10px]"
                />
              ) : (
                <MapPin
                  aria-hidden="true"
                  className={cn(
                    'mt-0.5 size-4 shrink-0',
                    hasItemPin ? 'text-primaryBlue' : 'text-muted-foreground'
                  )}
                />
              )}
              <span className="min-w-0">
                <span className="block font-semibold text-foreground">
                  {item.title}
                </span>
                {item.address && (
                  <span className="block text-sm text-muted-foreground">
                    {item.address}
                  </span>
                )}
                {item.details && (
                  <span className="block text-sm text-muted-foreground">
                    {item.details}
                  </span>
                )}
                {!hasItemPin && (
                  <span className="block text-xs text-muted-foreground">
                    {t('campus_map.no_pin')}
                  </span>
                )}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
  const map = pinned.length > 0 && (
    <div className="order-first min-w-0 md:order-none">
      <CampusMapCanvas
        items={items}
        active={active}
        overview={overview}
        onPinClick={(item) => select(item, 'pin')}
        onPopupClose={deselect}
        popup={
          active && (
            <CampusCard item={active} onClose={deselect} {...callbacks} />
          )
        }
        onFailed={() => setMapFailed(true)}
        mapLabel={labels?.mapLabel}
        tall={tall}
        startBounds={startBounds}
      />
      {mapFailed && active && (
        <div className="mt-2 rounded-xl border border-border bg-card p-3">
          <CampusCard item={active} {...callbacks} />
        </div>
      )}
      <p className="mt-2 flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        {!single && !overview ? (
          <button
            type="button"
            onClick={showAll}
            className="font-semibold text-primaryBlue hover:underline"
          >
            {t('campus_map.show_all')}
          </button>
        ) : (
          !active && (
            <span className="text-muted-foreground">
              {labels?.hint ?? t('campus_map.hint')}
            </span>
          )
        )}
      </p>
    </div>
  )

  if (listHidden && pinned.length > 0) return <div>{map}</div>

  if (folded) {
    return (
      <div>
        {map}
        <details
          className="group mt-3"
          onToggle={(event) => onListToggle?.(event.currentTarget.open)}
        >
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-sm font-semibold text-primaryBlue hover:underline [&::-webkit-details-marker]:hidden">
            {labels?.listToggle?.(items.length) ??
              t('campus_map.list_toggle', { count: items.length })}
            <ChevronDown
              aria-hidden="true"
              className="size-4 transition-transform group-open:rotate-180"
            />
          </summary>
          <div className="mt-2">{list}</div>
        </details>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'grid gap-4',
        pinned.length > 0 && 'md:grid-cols-[16rem_minmax(0,1fr)]'
      )}
    >
      {list}
      {/* Map first on phones: a long list above it hid it screens down */}
      {map}
    </div>
  )
}

/** What the popup on a selected pin shows: where it is and how to get there */
function CampusCard({
  item,
  onClose,
  onDirections,
  onWebsite,
  onCopyAddress,
  onPage
}: {
  item: CampusMapItem
  /** Shows a close button (in the popup) */
  onClose?: () => void
} & CampusCallbacks) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)

  const copyAddress = async () => {
    if (!item.address) return
    try {
      await navigator.clipboard.writeText(item.address)
      setCopied(true)
      toast.success(t('campus_map.address_copied'))
      onCopyAddress?.(item)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error(t('campus_map.copy_failed'))
    }
  }

  return (
    <div className="font-sans text-sm leading-normal text-foreground">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">{item.title}</p>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t('campus_map.close')}
            className="-mr-1 -mt-0.5 rounded-md p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        )}
      </div>
      {item.page && (
        // Its page here is the one action that matters (2026-12-11). No
        // official site beside it: a bare "Site oficial" read as "what's
        // this one for?", and the faculty page links it anyway.
        <Button asChild size="sm" className="mt-3 w-full">
          <Link to={item.page.to} onClick={() => onPage?.(item)}>
            {item.page.label}
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      )}
      {item.links && item.links.length > 0 && (
        <ul className="mt-2 divide-y divide-border border-y border-border">
          {item.links.map((link) => (
            <li key={link.to}>
              <Link
                to={link.to}
                onClick={link.onClick}
                className="flex items-center justify-between gap-2 py-2 font-medium text-primaryBlue hover:underline"
              >
                {link.label}
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {(hasPin(item) || (item.website && !item.page)) && (
        // Directions before the address: that is what people come for
        // (2026-12-22). `onDirections` counts them
        // (`campus_directions_clicked`)
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {hasPin(item) && (
            <a
              href={routeUrl(item)}
              target="_blank"
              rel="noopener noreferrer"
              title={t('campus_map.open_in_maps')}
              onClick={() => onDirections?.(item)}
              className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline"
            >
              <Navigation aria-hidden="true" className="size-3.5" />
              {t('campus_map.directions')}
            </a>
          )}
          {item.website && !item.page && (
            <a
              href={item.website}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onWebsite?.(item)}
              className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline"
            >
              {t('campus_map.website')}
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </a>
          )}
        </p>
      )}
      {/* Below the links and small: people want directions, not the
          address (2026-12-22). Still here to copy, or to read out. */}
      {item.address && (
        <div className="mt-2 flex items-start gap-1">
          <p className="min-w-0 text-xs text-muted-foreground">
            {item.address}
          </p>
          <button
            type="button"
            onClick={copyAddress}
            aria-label={t(
              copied ? 'campus_map.address_copied' : 'campus_map.copy_address'
            )}
            title={t('campus_map.copy_address')}
            className="-mt-0.5 shrink-0 rounded-md p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {copied ? (
              <Check aria-hidden="true" className="size-3.5 text-success" />
            ) : (
              <Copy aria-hidden="true" className="size-3.5" />
            )}
          </button>
        </div>
      )}
    </div>
  )
}

function CampusMapCanvas({
  items,
  active,
  overview,
  onPinClick,
  onPopupClose,
  popup,
  onFailed,
  mapLabel,
  tall,
  startBounds
}: {
  items: CampusMapItem[]
  tall?: boolean
  startBounds?: [[number, number], [number, number]]
  /** Replaces "Mapa dos campi" */
  mapLabel?: string
  active: CampusMapItem | null
  /** Zoom out to every pin when nothing is selected */
  overview: boolean
  onPinClick: (item: CampusMapItem) => void
  /** The popup closed by clicking the map elsewhere */
  onPopupClose: () => void
  /** Rendered into the popup on the active pin */
  popup: ReactNode
  onFailed: () => void
}) {
  const { t } = useTranslation()
  const lang = useLang()
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const pinsRef = useRef<Map<string, { marker: Marker; el: HTMLElement }>>(
    new Map()
  )
  const fitAllRef = useRef<(() => void) | null>(null)
  const onPinClickRef = useRef(onPinClick)
  const onPopupCloseRef = useRef(onPopupClose)
  const popupRef = useRef<Popup | null>(null)
  // The popup's DOM node, which React portals the card into
  const [popupNode, setPopupNode] = useState<HTMLElement | null>(null)
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    onPinClickRef.current = onPinClick
    onPopupCloseRef.current = onPopupClose
  }, [onPinClick, onPopupClose])

  // The pins only change when the data does, not on every parent render
  const pinSignature = items
    .filter(hasPin)
    .map((i) => `${i.key}@${positionKey(i)}:${i.pinLabel}:${i.logo ?? ''}`)
    .join('|')

  // Build the map once it is close to the viewport
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let cancelled = false
    let map: MapLibreMap | null = null
    let themeObserver: MutationObserver | null = null
    const pins = pinsRef.current
    const pinned = items.filter(hasPin)

    const start = async () => {
      try {
        const maplibre = (await import('maplibre-gl')).default
        await import('maplibre-gl/dist/maplibre-gl.css')
        if (cancelled) return

        const bounds = new maplibre.LngLatBounds()
        if (startBounds) {
          bounds.extend(startBounds[0])
          bounds.extend(startBounds[1])
        } else {
          for (const i of pinned) bounds.extend([i.longitude!, i.latitude!])
        }
        const fitOptions = { padding: startBounds ? 16 : 56, maxZoom: 15 }

        map = new maplibre.Map({
          container,
          style: STYLE_URL,
          bounds,
          fitBoundsOptions: fitOptions,
          cooperativeGestures: true,
          // The library's own texts are English only
          locale: {
            'Map.Title': t('campus_map.map_title'),
            'NavigationControl.ZoomIn': t('campus_map.zoom_in'),
            'NavigationControl.ZoomOut': t('campus_map.zoom_out'),
            'AttributionControl.ToggleAttribution': t(
              'campus_map.toggle_attribution'
            ),
            'CooperativeGesturesHandler.WindowsHelpText': t(
              'campus_map.zoom_hint_windows'
            ),
            'CooperativeGesturesHandler.MacHelpText': t(
              'campus_map.zoom_hint_mac'
            ),
            'CooperativeGesturesHandler.MobileHelpText': t(
              'campus_map.move_hint_touch'
            )
          },
          attributionControl: { compact: true },
          dragRotate: false,
          pitchWithRotate: false
        })
        map.touchZoomRotate.disableRotation()
        // Bottom, on every screen: at the top they covered the popup's
        // close button on phones (2026-12-11)
        map.addControl(
          new maplibre.NavigationControl({ showCompass: false }),
          'bottom-right'
        )
        mapRef.current = map
        fitAllRef.current = () =>
          map?.fitBounds(bounds, { ...fitOptions, duration: 1200 })

        map.on('style.load', () => {
          if (!map) return
          applyPalette(map, readPalette(), lang)
          setReady(true)
        })
        themeObserver = new MutationObserver(() => {
          if (map?.isStyleLoaded()) applyPalette(map, readPalette(), lang)
        })
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['class']
        })

        // One pin per spot: the first item there opens on click
        const bySpot = new Map<string, { marker: Marker; el: HTMLElement }>()
        const labelsAt = new Map<string, string[]>()
        const logosAt = new Map<string, string[]>()
        for (const item of pinned) {
          const labels = labelsAt.get(positionKey(item)) ?? []
          if (!labels.includes(item.pinLabel)) labels.push(item.pinLabel)
          labelsAt.set(positionKey(item), labels)
          const logos = logosAt.get(positionKey(item)) ?? []
          if (item.logo && !logos.includes(item.logo)) logos.push(item.logo)
          logosAt.set(positionKey(item), logos)
        }
        for (const item of pinned) {
          const spot = positionKey(item)
          const existing = bySpot.get(spot)
          if (existing) {
            pins.set(item.key, existing)
            continue
          }
          const el = document.createElement('button')
          el.type = 'button'
          el.className = 'campus-pin'
          el.setAttribute('aria-label', item.title)
          // The school's logo when it has one (a shared pin stacks up to
          // three), the brand dot otherwise
          const logos = logosAt.get(spot)!.slice(0, 3)
          const mark = document.createElement('span')
          if (logos.length > 0) {
            mark.className = 'campus-pin-logos'
            for (const logo of logos) {
              const tile = document.createElement('span')
              tile.className = 'campus-pin-logo'
              const img = document.createElement('img')
              img.src = getAssetUrl(logo)
              img.alt = ''
              tile.appendChild(img)
              mark.appendChild(tile)
            }
          } else {
            mark.className = 'campus-pin-dot'
          }
          el.appendChild(mark)
          const label = document.createElement('span')
          label.className = 'campus-pin-label'
          el.appendChild(label)
          // A shared pin names everyone there: "ESPP · ISTA · IBS"
          el.querySelector('.campus-pin-label')!.textContent = labelsAt
            .get(spot)!
            .join(' · ')
          el.addEventListener('click', (event) => {
            event.stopPropagation()
            onPinClickRef.current(item)
          })
          const marker = new maplibre.Marker({ element: el, anchor: 'center' })
            .setLngLat([item.longitude!, item.latitude!])
            .addTo(map)
          const pin = { marker, el }
          bySpot.set(spot, pin)
          pins.set(item.key, pin)
        }

        const node = document.createElement('div')
        const popup = new maplibre.Popup({
          anchor: 'bottom',
          offset: 18,
          maxWidth: '18rem',
          closeButton: false,
          focusAfterOpen: false,
          className: 'campus-popup'
        }).setDOMContent(node)
        // Also fires on our own remove(); harmless, the state already agrees
        popup.on('close', () => {
          if (!cancelled) onPopupCloseRef.current()
        })
        popupRef.current = popup
        setPopupNode(node)
      } catch (error) {
        console.error('Campus map failed to load', error)
        if (!cancelled) {
          setFailed(true)
          onFailed()
        }
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect()
          void start()
        }
      },
      { rootMargin: '300px' }
    )
    observer.observe(container)

    return () => {
      cancelled = true
      observer.disconnect()
      themeObserver?.disconnect()
      pins.clear()
      popupRef.current?.remove()
      popupRef.current = null
      setPopupNode(null)
      map?.remove()
      mapRef.current = null
      setReady(false)
    }
    // `items` is read through `pinSignature`, which changes when the pins do
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinSignature, lang])

  // Follow the selection: highlight its pin and zoom to it, or back out on
  // "Ver todos" (letting go of a campus leaves the map where it is)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const activePin = active ? pinsRef.current.get(active.key) : null
    for (const { el } of pinsRef.current.values()) {
      el.classList.toggle('is-active', el === activePin?.el)
    }
    if (active && hasPin(active)) {
      map.flyTo({
        center: [active.longitude!, active.latitude!],
        zoom: 16,
        // The pin sits below the middle, so its popup fits above it
        offset: [0, 70],
        duration: 1600
      })
    } else if (overview) {
      fitAllRef.current?.()
    }
  }, [active, overview, ready])

  // The popup follows the selection
  useEffect(() => {
    const map = mapRef.current
    const popup = popupRef.current
    if (!map || !popup || !ready) return
    if (active && hasPin(active)) {
      popup.setLngLat([active.longitude!, active.latitude!])
      if (!popup.isOpen()) popup.addTo(map)
    } else if (popup.isOpen()) {
      popup.remove()
    }
  }, [active, ready])

  return (
    // `isolate`: MapLibre's own layers (the "use two fingers" screen is at
    // z-index 99999) stay inside the map, under the sticky header
    <div
      className={cn(
        'relative isolate w-full overflow-hidden rounded-xl border border-border bg-muted',
        tall ? 'h-[65vh] min-h-80 md:h-[36rem]' : 'h-80 md:h-[26rem]'
      )}
    >
      <div
        ref={containerRef}
        role="region"
        aria-label={mapLabel ?? t('campus_map.map_label')}
        // A size, not `absolute inset-0`: MapLibre's .maplibregl-map sets
        // position: relative and would collapse it
        className="campus-map h-full w-full"
      />
      {failed && (
        <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
          {t('campus_map.map_failed')}
        </p>
      )}
      {popupNode && createPortal(popup, popupNode)}
    </div>
  )
}
