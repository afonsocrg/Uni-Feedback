/**
 * What a student chose on a degree's curricular plan, remembered per plan so it
 * survives navigating away and back (to a course page and back, to the course
 * listing and back) and switching language.
 *
 * Keyed by the plan's id, never by slugs or names: the PT and EN pages share
 * the origin (and so localStorage) but not their slugs, and a version's facet
 * values are translated ("Ramo Biologia Marinha" / "Marine Biology"). The pick
 * is stored by version ids for the same reason (`encodePick`).
 *
 * The degree page and the course listing share the pick, so a ramo chosen on
 * one is the ramo on the other. Their years don't share: the degree page opens
 * with every year closed and remembers the open ones, the listing opens with
 * every year shown and remembers the folded ones.
 */

import type { VersionAxis, VersionPick } from '~/components/degree/planVersions'
import type { PlanVersion } from '~/lib/degreePlan.server'
import { STORAGE_KEYS } from './constants'

/** Per axis index, the id of a version with the picked value on it */
type StoredPick = Record<string, number>

interface StoredPlanState {
  pick?: StoredPick
  /** Degree page: the years open */
  openYears?: number[]
  /** Course listing: the years folded */
  collapsedYears?: number[]
  updatedAt: number
}

type Store = Record<string, StoredPlanState>

/** Plans kept; the least recently changed go first */
const MAX_PLANS = 30

function readStore(): Store {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DEGREE_PLAN_STATE)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function loadPlanState(planId: number): StoredPlanState | null {
  return readStore()[planId] ?? null
}

export function savePlanState(
  planId: number,
  patch: Partial<Omit<StoredPlanState, 'updatedAt'>>
): void {
  if (typeof window === 'undefined') return
  try {
    const store = readStore()
    store[planId] = { ...store[planId], ...patch, updatedAt: Date.now() }
    const kept = Object.entries(store)
      .sort(([, a], [, b]) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .slice(0, MAX_PLANS)
    localStorage.setItem(
      STORAGE_KEYS.DEGREE_PLAN_STATE,
      JSON.stringify(Object.fromEntries(kept))
    )
  } catch (error) {
    console.warn('Failed to save plan state:', error)
  }
}

/**
 * A pick in language-neutral form: per axis, a version that has the value
 * (null, "Sem minor", included). Axes on "Todos" have no key.
 */
export function encodePick(
  versions: PlanVersion[],
  axes: VersionAxis[],
  pick: VersionPick
): StoredPick {
  const out: StoredPick = {}
  axes.forEach((axis, i) => {
    if (!(i in pick)) return
    const version = versions.find((v) => axis.valueOf(v) === pick[i])
    if (version) out[i] = version.id
  })
  return out
}

/**
 * The stored pick back on today's versions. An axis whose version is gone (the
 * plan was reloaded) is dropped to "Todos"; null when nothing is left of it.
 */
export function decodePick(
  versions: PlanVersion[],
  axes: VersionAxis[],
  stored: StoredPick | undefined
): VersionPick | null {
  if (!stored) return null
  const pick: VersionPick = {}
  for (const [key, versionId] of Object.entries(stored)) {
    const i = Number(key)
    const version = versions.find((v) => v.id === versionId)
    if (!axes[i] || !version) continue
    pick[i] = axes[i].valueOf(version)
  }
  return Object.keys(pick).length > 0 || Object.keys(stored).length === 0
    ? pick
    : null
}
