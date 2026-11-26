import { useTranslation } from 'react-i18next'
import type { PlanVersion } from '~/lib/degreePlan.server'
import { ToggleChip } from '../common/ToggleChip'
import { PlanDescription } from './PlanDescription'
import {
  changePick,
  matchingVersions,
  versionAxes,
  type VersionPick
} from './planVersions'

/** What a pick changed: the axis row clicked and its value (null: none) */
export interface PlanVersionPick {
  axis?: string
  value?: string | null
}

interface PlanVersionPickerProps {
  versions: PlanVersion[]
  versionId: number | null
  onSelect: (version: PlanVersion, pick: PlanVersionPick) => void
  /** The picked version's text expanded or collapsed (for analytics) */
  onDescriptionToggle?: (version: PlanVersion, expanded: boolean) => void
}

/** The axis row clicked in the partial picker and its value ("all": Todos) */
export interface PlanVersionPartialChange {
  /** null for the unnamed axis (Versão A/B) */
  axis: string | null
  value: string | null
}

interface PlanVersionPartialPickerProps {
  versions: PlanVersion[]
  /** Per axis a value, or no key for "Todos" */
  pick: VersionPick
  onPickChange: (pick: VersionPick, change: PlanVersionPartialChange) => void
}

const same = (a: string | null, b: string | null) => a === b

/**
 * Picks a plan version. A plan whose versions have facets (migration 0065:
 * Ramo, Minor) gets one row of chips per axis, so LMA's 11 ramo and minor
 * combinations are 2 + 5 chips, not 11. Versions without facets (Nova SBE's
 * Versão A/B, FDUL's turmas) are one row, as before.
 *
 * Earlier rows lead: a value on a later row that doesn't exist with the
 * earlier picks is shown disabled (LMA's Minor em Química only goes with one
 * ramo). Changing an earlier row keeps the later picks when that combination
 * exists, else lands on the closest one (the first in plan order).
 */
export function PlanVersionPicker(
  props:
    | (PlanVersionPickerProps & { allowAll?: false })
    | (PlanVersionPartialPickerProps & { allowAll: true })
) {
  if (props.allowAll) return <PartialPicker {...props} />
  return <SinglePicker {...props} />
}

/**
 * The chips, then the picked version's text (migration 0067): the route's
 * rules said once, not repeated in each option block (FCUL MEI's "2 das 3
 * cadeiras nucleares da área ...").
 */
function SinglePicker(props: PlanVersionPickerProps) {
  const current =
    props.versions.find((v) => v.id === props.versionId) ?? props.versions[0]
  return (
    <div className="space-y-3">
      <SingleChips {...props} />
      {current?.description && (
        <PlanDescription
          key={current.id}
          text={current.description}
          onToggle={(expanded) =>
            props.onDescriptionToggle?.(current, expanded)
          }
        />
      )}
    </div>
  )
}

function SingleChips({
  versions,
  versionId,
  onSelect
}: PlanVersionPickerProps) {
  const { t } = useTranslation('browse')
  const current = versions.find((v) => v.id === versionId) ?? versions[0]
  const axes = versions[0]?.facets ?? []
  const faceted =
    axes.length > 0 && versions.every((v) => v.facets.length === axes.length)

  if (!faceted || !current) {
    return (
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={t('degree_page.plan.version_label')}
      >
        <span className="text-xs font-medium text-muted-foreground">
          {t('degree_page.plan.version_label')}
        </span>
        {versions.map((version) => (
          <ToggleChip
            key={version.id}
            label={version.name}
            isActive={versionId === version.id}
            onClick={() => onSelect(version, {})}
          />
        ))}
      </div>
    )
  }

  const picked = current.facets.map((f) => f.value)

  // Every value an axis takes, in plan order, none first
  const valuesOf = (i: number) => {
    const seen: (string | null)[] = []
    for (const v of versions) {
      const value = v.facets[i].value
      if (!seen.some((s) => same(s, value))) seen.push(value)
    }
    return seen.sort((a, b) => (a === null ? -1 : b === null ? 1 : 0))
  }

  // A version with the earlier picks and this value: the one keeping the most
  // later picks, the first in plan order on a tie
  const target = (i: number, value: string | null) => {
    let best: PlanVersion | null = null
    let bestScore = -1
    for (const v of versions) {
      const f = v.facets
      if (!same(f[i].value, value)) continue
      if (picked.slice(0, i).some((p, j) => !same(f[j].value, p))) continue
      const score = picked.filter((p, j) => j > i && same(f[j].value, p)).length
      if (score > bestScore) {
        best = v
        bestScore = score
      }
    }
    return best
  }

  return (
    <div className="space-y-2">
      {axes.map((axis, i) => (
        <div
          key={i}
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label={axis.axis}
        >
          <span className="text-xs font-medium text-muted-foreground">
            {axis.axis}
          </span>
          {valuesOf(i).map((value) => {
            const to = target(i, value)
            const label =
              value ??
              versions.find((v) => v.facets[i].value === null)?.facets[i]
                .noneLabel ??
              t('degree_page.plan.version_none')
            return (
              <ToggleChip
                key={value ?? ''}
                label={label}
                isActive={same(picked[i], value)}
                disabled={to === null}
                onClick={() => {
                  if (to) onSelect(to, { axis: axis.axis, value })
                }}
              />
            )
          })}
        </div>
      ))}
    </div>
  )
}

/**
 * The course browser's picker (`allowAll`): each row opens with "Todos" (for
 * the unnamed row, "Todas"), so a student can pick some axes or none and see
 * every course those versions allow. A value that doesn't combine with the
 * other picks is disabled; picking one drops the others that no longer
 * combine with it.
 */
function PartialPicker({
  versions,
  pick,
  onPickChange
}: PlanVersionPartialPickerProps) {
  const { t } = useTranslation('browse')
  const axes = versionAxes(versions)

  return (
    <div className="space-y-2">
      {axes.map((axis, i) => {
        const name = axis.name ?? t('degree_page.plan.version_label')
        const change = (value: string | null | undefined) =>
          onPickChange(changePick(versions, axes, pick, i, value), {
            axis: axis.name,
            value: value === undefined ? 'all' : value
          })
        return (
          <div
            key={i}
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label={name}
          >
            <span className="text-xs font-medium text-muted-foreground">
              {name}
            </span>
            <ToggleChip
              label={
                axis.name === null
                  ? t('degree_page.plan.version_all_versions')
                  : t('degree_page.plan.version_all')
              }
              isActive={!(i in pick)}
              onClick={() => change(undefined)}
            />
            {axis.values.map((value) => {
              const possible =
                matchingVersions(versions, axes, { ...pick, [i]: value })
                  .length > 0
              return (
                <ToggleChip
                  key={value ?? ''}
                  label={
                    value ??
                    axis.noneLabel ??
                    t('degree_page.plan.version_none')
                  }
                  isActive={i in pick && pick[i] === value}
                  disabled={!possible}
                  onClick={() => change(value)}
                />
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
