import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn
} from '@uni-feedback/ui'
import { Globe, Hourglass, List, Map as MapIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { useLang } from '~/hooks'
import { useDebounce } from '~/hooks/useDebounce'
import type { PerkCard as PerkCardData } from '~/lib/perks.server'
import { analytics, type PerkFilter } from '~/utils/analytics'
import { getPerksPromotionPath } from '~/utils/i18n-routes'
import {
  NO_PERK_FILTERS,
  categoryIcon,
  filterPerks,
  readPerkFilters,
  writePerkFilters,
  type PerkFilters
} from '~/utils/perks'
import { CampusMap, type CampusMapItem } from '../common/campusMap'
import { FilterRow } from '../common/FilterRow'
import { SearchInput } from '../common/SearchInput'
import { PerkCard } from './PerkCard'
import { perkMapItems } from './perkMapItems'
import { PerksHeader, type PerksStudentPoints } from './PerksHeader'

interface Category {
  slug: string
  name: string
  icon: string
}

/** A filter chip with an optional icon (categories, "Online", "A acabar"). */
function FilterToggle({
  label,
  icon: Icon,
  active,
  onClick
}: {
  label: string
  icon?: React.ComponentType<{ className?: string }>
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors',
        active
          ? 'border-primaryBlue/30 bg-primary/10 text-primaryBlue'
          : 'border-border bg-background text-foreground hover:bg-muted'
      )}
    >
      {Icon && <Icon className="size-4" aria-hidden="true" />}
      {label}
    </button>
  )
}

/** The category dropdown's "every category" entry (Radix wants a value). */
const ALL_CATEGORIES = 'all'

/** `?map=1`: the map in place of the grid. Not a filter: clearing keeps it. */
const MAP_PARAM = 'map'

/**
 * Where the map opens (Afonso, 2026-12-20): Lisbon, with Carcavelos to the
 * west and Costa da Caparica to the south. Pins outside it (Porto, Leiria,
 * Setúbal) are a zoom out away.
 */
const LISBON_AREA: [[number, number], [number, number]] = [
  [-9.35, 38.62],
  [-9.08, 38.79]
]

/**
 * `/vantagens` (plan step 14): a one-line header, search and filters (state in
 * the URL; the categories in one dropdown, Afonso 2026-12-22: seven chips were
 * too noisy), and the promotions as a card grid. "Ver no mapa", in the search
 * field, swaps the grid for a map of the filtered promotions' locations
 * (Afonso, 2026-12-20: a grid, with the map on demand, replaced the list
 * beside a map). One pin per partner location (V2); no distance and no
 * location request (D55).
 */
export function PerksListPage({
  promotions,
  categories,
  firstMinPoints,
  student,
  now
}: {
  promotions: PerkCardData[]
  categories: Category[]
  firstMinPoints: number | null
  student: PerksStudentPoints | null
  now: Date
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = readPerkFilters(searchParams)
  const [query, setQuery] = useState(filters.query)
  const mapOpen = searchParams.get(MAP_PARAM) === '1'

  const setFilters = (next: PerkFilters) => {
    const params = writePerkFilters(next)
    if (mapOpen) params.set(MAP_PARAM, '1')
    setSearchParams(params, { replace: true, preventScrollReset: true })
  }

  // Only the categories some promotion is in: no chip that empties the list.
  const usedCategories = useMemo(
    () =>
      categories.filter((category) =>
        promotions.some((card) => card.categories.includes(category.slug))
      ),
    [categories, promotions]
  )
  const visible = filterPerks(promotions, { ...filters, query }, now)

  // Entry of the funnel: once per page view.
  const viewedRef = useRef(false)
  useEffect(() => {
    if (viewedRef.current) return
    viewedRef.current = true
    analytics.perks.listViewed({
      isAuthenticated: student !== null,
      promotionCount: promotions.length
    })
  }, [student, promotions.length])

  // The search goes to the URL and to analytics once typing settles.
  const settledQuery = useDebounce(query, 600)
  const lastTracked = useRef<string | null>(null)
  useEffect(() => {
    if (settledQuery === filters.query) return
    setFilters({ ...filters, query: settledQuery })
    if (settledQuery.trim() && settledQuery !== lastTracked.current) {
      lastTracked.current = settledQuery
      analytics.perks.searchPerformed({
        queryLength: settledQuery.trim().length,
        resultsCount: filterPerks(
          promotions,
          { ...filters, query: settledQuery },
          now
        ).length
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settledQuery])

  const toggle = (
    filter: PerkFilter,
    next: PerkFilters,
    value: string | null,
    active: boolean
  ) => {
    setFilters(next)
    analytics.perks.filterChanged({
      filter,
      value,
      active,
      resultsCount: filterPerks(promotions, next, now).length
    })
  }

  const mapItems: CampusMapItem[] = useMemo(() => {
    // One pin per location, with every promotion that is valid there
    const pins = new Map<string, CampusMapItem>()
    visible.forEach((card, position) => {
      const link = {
        to: getPerksPromotionPath(lang, card.partner.slug, card.id),
        label: card.title,
        onClick: () =>
          analytics.perks.cardClicked({
            promotionId: card.id,
            partnerSlug: card.partner.slug,
            position,
            from: 'map',
            soldOut: card.soldOut
          })
      }
      for (const item of perkMapItems(card.partner, card.locations)) {
        const pin = pins.get(item.key)
        pins.set(item.key, {
          ...item,
          links: [...(pin?.links ?? []), link]
        })
      }
    })
    return [...pins.values()]
  }, [visible, lang])

  const hasFilters =
    filters.category !== null ||
    filters.online ||
    filters.endingSoon ||
    query.trim() !== ''

  const list =
    visible.length === 0 ? (
      <div className="rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground">
        {promotions.length === 0 ? (
          t('list.empty')
        ) : (
          <>
            <p>{t('list.empty_filtered')}</p>
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  setFilters(NO_PERK_FILTERS)
                }}
                className="mt-2 font-medium text-primaryBlue underline-offset-4 hover:underline"
              >
                {t('list.clear_filters')}
              </button>
            )}
          </>
        )}
      </div>
    ) : (
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((card, position) => (
          <li key={card.id} className="flex">
            <PerkCard
              card={card}
              now={now}
              onClick={() =>
                analytics.perks.cardClicked({
                  promotionId: card.id,
                  partnerSlug: card.partner.slug,
                  position,
                  from: 'list',
                  soldOut: card.soldOut
                })
              }
            />
          </li>
        ))}
      </ul>
    )

  const map = mapItems.length > 0 && (
    <CampusMap
      items={mapItems}
      listCollapsed
      tall
      startBounds={LISBON_AREA}
      labels={{
        mapLabel: t('list.map_label'),
        hint: t('list.map_hint'),
        listToggle: (count) => t('list.map_list_toggle', { count })
      }}
    />
  )

  // Back closes the map: opening it is a step, not a replace.
  const setMapOpen = (open: boolean) => {
    const params = new URLSearchParams(searchParams)
    if (open) params.set(MAP_PARAM, '1')
    else params.delete(MAP_PARAM)
    setSearchParams(params, { preventScrollReset: true })
    analytics.perks.mapToggled({ open, pinCount: mapItems.length })
  }

  const mapButton = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-pressed={mapOpen}
      aria-label={mapOpen ? t('list.show_list') : t('list.show_map')}
      onClick={() => setMapOpen(!mapOpen)}
    >
      {mapOpen ? (
        <List className="size-4" aria-hidden="true" />
      ) : (
        <MapIcon className="size-4" aria-hidden="true" />
      )}
      <span className="hidden sm:inline">
        {mapOpen ? t('list.show_list') : t('list.show_map')}
      </span>
    </Button>
  )

  return (
    <div className="container mx-auto px-4 py-6 md:py-10">
      <div className="mx-auto max-w-6xl">
        <PerksHeader student={student} firstMinPoints={firstMinPoints} />

        <div className="space-y-3">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={t('list.search_placeholder')}
            trailing={mapButton}
          />
          <FilterRow
            filters={
              <>
                <Select
                  value={filters.category ?? ALL_CATEGORIES}
                  onValueChange={(value) => {
                    const category = value === ALL_CATEGORIES ? null : value
                    toggle(
                      'category',
                      { ...filters, query, category },
                      category ?? filters.category,
                      category !== null
                    )
                  }}
                >
                  <SelectTrigger
                    aria-label={t('list.filter_category')}
                    className={cn(
                      'h-auto rounded-full px-3 py-1 text-sm shadow-none',
                      filters.category &&
                        'border-primaryBlue/30 bg-primary/10 text-primaryBlue'
                    )}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_CATEGORIES}>
                      {t('list.all_categories')}
                    </SelectItem>
                    {usedCategories.map((category) => {
                      const Icon = categoryIcon(category.icon)
                      return (
                        <SelectItem key={category.slug} value={category.slug}>
                          {Icon && (
                            <Icon className="size-4" aria-hidden="true" />
                          )}
                          {category.name}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
                <FilterToggle
                  label={t('list.filter_online')}
                  icon={Globe}
                  active={filters.online}
                  onClick={() =>
                    toggle(
                      'online',
                      { ...filters, query, online: !filters.online },
                      null,
                      !filters.online
                    )
                  }
                />
                <FilterToggle
                  label={t('list.filter_ending')}
                  icon={Hourglass}
                  active={filters.endingSoon}
                  onClick={() =>
                    toggle(
                      'ending_soon',
                      { ...filters, query, endingSoon: !filters.endingSoon },
                      null,
                      !filters.endingSoon
                    )
                  }
                />
              </>
            }
          />
        </div>

        <p className="mt-4 mb-3 text-sm text-muted-foreground">
          {t('list.count', { count: visible.length })}
        </p>

        {/* About two rows of cards: a filter that leaves one row, or none,
            doesn't pull the footer up the page (Afonso, 2026-12-22) */}
        <div className="min-h-[26rem]">
          {mapOpen && mapItems.length > 0 ? map : list}
        </div>
      </div>
    </div>
  )
}
