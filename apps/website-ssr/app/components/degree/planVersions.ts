import type { PlanVersion } from '~/lib/degreePlan.server'

/**
 * How a plan's versions are picked, shared by `PlanVersionPicker` and the
 * course browser's merged listing (`PlanMergedList`).
 *
 * A plan whose versions have facets (migration 0065: Ramo, Minor) has one axis
 * per facet; one without them (Nova SBE's Versão A/B, FDUL's turmas) has a
 * single unnamed axis whose values are the versions' names.
 */
export interface VersionAxis {
  /** The row's label; null for the unnamed axis */
  name: string | null
  /** Every value, in plan order, none (null) first */
  values: (string | null)[]
  /** How none reads on this axis ("Sem minor"), when it has one */
  noneLabel: string | null
  valueOf: (version: PlanVersion) => string | null
}

/**
 * A partial pick: per axis (by index), a value, null for none on that axis, or
 * no key at all for "Todos" (every value). `{}` is every version.
 */
export type VersionPick = Partial<Record<number, string | null>>

const uniqueValues = (values: (string | null)[]) => {
  const seen: (string | null)[] = []
  for (const value of values) if (!seen.includes(value)) seen.push(value)
  return seen.sort((a, b) => (a === null ? -1 : b === null ? 1 : 0))
}

export function isFaceted(versions: PlanVersion[]) {
  const count = versions[0]?.facets.length ?? 0
  return count > 0 && versions.every((v) => v.facets.length === count)
}

export function versionAxes(versions: PlanVersion[]): VersionAxis[] {
  if (versions.length === 0) return []
  if (isFaceted(versions))
    return versions[0].facets.map((facet, i) => ({
      name: facet.axis,
      values: uniqueValues(versions.map((v) => v.facets[i].value)),
      noneLabel:
        versions.find((v) => v.facets[i].value === null)?.facets[i].noneLabel ??
        null,
      valueOf: (v) => v.facets[i].value
    }))
  return [
    {
      name: null,
      values: versions.map((v) => v.name),
      noneLabel: null,
      valueOf: (v) => v.name
    }
  ]
}

/** The versions a pick allows */
export function matchingVersions(
  versions: PlanVersion[],
  axes: VersionAxis[],
  pick: VersionPick
) {
  return versions.filter((version) =>
    axes.every((axis, i) => !(i in pick) || axis.valueOf(version) === pick[i])
  )
}

/**
 * A new value on one axis (undefined: "Todos"). The other picks that no longer
 * combine with it are dropped, so the pick always matches a version.
 */
export function changePick(
  versions: PlanVersion[],
  axes: VersionAxis[],
  pick: VersionPick,
  axisIndex: number,
  value: string | null | undefined
): VersionPick {
  const next: VersionPick = { ...pick }
  if (value === undefined) delete next[axisIndex]
  else next[axisIndex] = value
  for (let k = 0; k < axes.length; k++)
    if (
      k !== axisIndex &&
      k in next &&
      matchingVersions(versions, axes, next).length === 0
    )
      delete next[k]
  return next
}

/** The pick that lands exactly on one version */
export function pickOfVersion(
  axes: VersionAxis[],
  version: PlanVersion
): VersionPick {
  return Object.fromEntries(
    axes.map((axis, i) => [i, axis.valueOf(version)])
  ) as VersionPick
}

/**
 * Where the course browser opens: every version ("Todos" on every axis) when
 * there are facets or more than 3 versions (FCUL's ramos and minors, MEI's
 * specializations), where one version would hide most of the degree; else the
 * first version, as the degree page does (Nova SBE's A/B, FDUL's turmas).
 */
export function defaultPick(versions: PlanVersion[]): VersionPick {
  if (versions.length === 0) return {}
  if (isFaceted(versions) || versions.length > 3) return {}
  return pickOfVersion(versionAxes(versions), versions[0])
}

/**
 * What tells the versions holding a course apart from the matching versions
 * that don't: per axis where they differ, the values they have ("Ramo
 * Biologia Marinha", "Minor em Química"; for the unnamed axis the versions'
 * names). Empty when the course is in every matching version. `label` turns
 * an (axis, value) into words.
 */
export function describeVersions(
  axes: VersionAxis[],
  matching: PlanVersion[],
  holding: Set<number>,
  label: (axis: VersionAxis, value: string | null) => string
): string[] {
  if (matching.every((v) => holding.has(v.id))) return []
  const inSet = matching.filter((v) => holding.has(v.id))
  const out: string[] = []
  for (const axis of axes) {
    const all = uniqueValues(matching.map(axis.valueOf))
    const here = uniqueValues(inSet.map(axis.valueOf))
    if (here.length === all.length) continue
    for (const value of here) out.push(label(axis, value))
  }
  return out
}
