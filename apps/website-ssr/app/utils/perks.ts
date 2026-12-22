import {
  Beer,
  Car,
  Clapperboard,
  Dumbbell,
  GraduationCap,
  Scissors,
  Shirt,
  ShoppingBag,
  Sparkles,
  Tag,
  Utensils,
  type LucideIcon
} from 'lucide-react'

/**
 * Perks list logic shared by the page and its tests: the filters (D54), the
 * search, and the end date in Lisbon days. Pure, so the server and the
 * browser render the same list for the same `now`.
 */

/** "A acabar": promotions that end within this many days (D54). */
export const ENDING_SOON_DAYS = 7

const LISBON = 'Europe/Lisbon'

/** The calendar day of an instant in Lisbon, as days since the epoch. */
function lisbonDay(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: LISBON,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(at)
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value)
  return Date.UTC(get('year'), get('month') - 1, get('day')) / 86_400_000
}

/** Whether an instant falls on today's date in Lisbon. */
export function isLisbonToday(at: Date): boolean {
  return lisbonDay(at) === lisbonDay(new Date())
}

/**
 * Whole Lisbon days from `now` to the end: 0 is "ends today", 1 "tomorrow".
 * Null for a promotion with no end.
 */
export function daysLeft(expiresAt: Date | null, now: Date): number | null {
  if (!expiresAt) return null
  return Math.max(0, lisbonDay(expiresAt) - lisbonDay(now))
}

/**
 * The short date of an end: "30 abr", "30 Apr". The year only when the end is
 * more than a year away (Afonso, 2026-12-22): "30 abr" can only mean the next
 * one.
 */
export function shortEndDate(expiresAt: Date, now: Date, lang: string): string {
  const locale = lang === 'en' ? 'en-GB' : 'pt-PT'
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Lisbon', ...options })
      .format(expiresAt)
      .replace('.', '')
  const date = `${part({ day: 'numeric' })} ${part({ month: 'short' })}`
  const yearAway = expiresAt.getTime() - now.getTime() > 365 * 24 * 3600 * 1000
  return yearAway ? `${date} ${part({ year: 'numeric' })}` : date
}

export function isEndingSoon(expiresAt: Date | null, now: Date): boolean {
  const days = daysLeft(expiresAt, now)
  return days !== null && days <= ENDING_SOON_DAYS
}

/** Lower case, without accents: "Explicações" matches "explicacoes". */
export function normalizeSearch(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

export interface PerkFilters {
  /** A category slug, or null for all. */
  category: string | null
  online: boolean
  endingSoon: boolean
  query: string
}

export const NO_PERK_FILTERS: PerkFilters = {
  category: null,
  online: false,
  endingSoon: false,
  query: ''
}

interface FilterableCard {
  title: string
  isOnline: boolean
  expiresAt: Date | null
  categories: string[]
  partner: { name: string }
}

export function filterPerks<T extends FilterableCard>(
  cards: T[],
  filters: PerkFilters,
  now: Date
): T[] {
  const query = normalizeSearch(filters.query)
  return cards.filter(
    (card) =>
      (!filters.category || card.categories.includes(filters.category)) &&
      (!filters.online || card.isOnline) &&
      (!filters.endingSoon || isEndingSoon(card.expiresAt, now)) &&
      (!query ||
        normalizeSearch(card.partner.name).includes(query) ||
        normalizeSearch(card.title).includes(query))
  )
}

/**
 * The filters in the URL, so a filtered list can be shared and survives
 * "back". Short, language-free keys.
 */
export const PERK_FILTER_PARAMS = {
  category: 'c',
  online: 'online',
  endingSoon: 'ending',
  query: 'q'
} as const

export function readPerkFilters(params: URLSearchParams): PerkFilters {
  return {
    category: params.get(PERK_FILTER_PARAMS.category) || null,
    online: params.get(PERK_FILTER_PARAMS.online) === '1',
    endingSoon: params.get(PERK_FILTER_PARAMS.endingSoon) === '1',
    query: params.get(PERK_FILTER_PARAMS.query) ?? ''
  }
}

export function writePerkFilters(filters: PerkFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.category)
    params.set(PERK_FILTER_PARAMS.category, filters.category)
  if (filters.online) params.set(PERK_FILTER_PARAMS.online, '1')
  if (filters.endingSoon) params.set(PERK_FILTER_PARAMS.endingSoon, '1')
  if (filters.query) params.set(PERK_FILTER_PARAMS.query, filters.query)
  return params
}

/** Category icons (`categories.icon` holds a lucide name); a tag when unknown. */
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  dumbbell: Dumbbell,
  'graduation-cap': GraduationCap,
  utensils: Utensils,
  beer: Beer,
  sparkles: Sparkles,
  clapperboard: Clapperboard,
  shirt: Shirt,
  car: Car,
  scissors: Scissors,
  'shopping-bag': ShoppingBag
}

export function categoryIcon(name: string): LucideIcon {
  return CATEGORY_ICONS[name] ?? Tag
}
