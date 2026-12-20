import { and, asc, eq, gte, sum } from 'drizzle-orm'
import { database } from '../context'
import { levels, pointRegistry, type Level } from '../schema'
import { levelFor, nextLevelFor } from './rules'

/**
 * Perk points (perks D14, D15): every point a student logged, whatever its
 * source, since the start of the PREVIOUS six-month window. Windows start on
 * 1 September and 1 March at midnight, Lisbon time. Derived, never stored.
 */

const PERKS_TIME_ZONE = 'Europe/Lisbon'

/** Wall-clock date and time of an instant in a time zone. */
function zonedParts(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric'
  }).formatToParts(at)
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value)
  return {
    year: get('year'),
    month: get('month'), // 1-12
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second')
  }
}

/** The instant of midnight on a date (month 1-12) in a time zone. */
function zonedMidnight(
  year: number,
  month: number,
  day: number,
  timeZone: string
): Date {
  const wallClock = Date.UTC(year, month - 1, day)
  // The zone's offset at that moment: guess with the UTC instant, then correct
  // once (no DST change happens at midnight on 1 March or 1 September).
  const offsetAt = (instant: number) => {
    const p = zonedParts(new Date(instant), timeZone)
    return (
      Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - instant
    )
  }
  const firstGuess = wallClock - offsetAt(wallClock)
  return new Date(wallClock - offsetAt(firstGuess))
}

/**
 * Start of the previous window: perk points count from here. On 2027-02-10
 * the current window started 2026-09-01, so points count from 2026-03-01.
 */
export function perkWindowStart(now: Date): Date {
  const { year, month } = zonedParts(now, PERKS_TIME_ZONE)
  // Start of the current window, as (year, month).
  const [currentYear, currentMonth] =
    month >= 9 ? [year, 9] : month >= 3 ? [year, 3] : [year - 1, 9]
  // Six months before it.
  const [previousYear, previousMonth] =
    currentMonth === 9 ? [currentYear, 3] : [currentYear - 1, 9]
  return zonedMidnight(previousYear, previousMonth, 1, PERKS_TIME_ZONE)
}

export interface PerkPoints {
  points: number
  /** Points logged from this instant on count. */
  countsSince: Date
  /** Highest level reached, or null (below the first). */
  level: Level | null
  /** The next level up, or null (at the top). */
  nextLevel: Level | null
}

/** All levels, lowest rank first. */
export function getLevels(): Promise<Level[]> {
  return database().select().from(levels).orderBy(asc(levels.rank))
}

/** A student's perk points now, with their level and the next one. */
export async function getPerkPoints(
  userId: number,
  now: Date = new Date()
): Promise<PerkPoints> {
  const countsSince = perkWindowStart(now)
  const [[row], allLevels] = await Promise.all([
    database()
      .select({ points: sum(pointRegistry.amount).mapWith(Number) })
      .from(pointRegistry)
      .where(
        and(
          eq(pointRegistry.userId, userId),
          gte(pointRegistry.createdAt, countsSince)
        )
      ),
    getLevels()
  ])
  const points = row?.points ?? 0
  return {
    points,
    countsSince,
    level: levelFor(points, allLevels),
    nextLevel: nextLevelFor(points, allLevels)
  }
}
