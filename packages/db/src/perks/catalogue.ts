import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm'
import { database } from '../context'
import {
  categories,
  claims,
  levels,
  partnerCodes,
  partnerLinks,
  partnerLocations,
  partners,
  promotions,
  promotionsCategories,
  promotionsPartnerLocations,
  redemptions,
  type CodeSource,
  type EntityLinkKind,
  type PromotionStatus
} from '../schema'
import { getPerkPoints } from './points'
import {
  claimDecision,
  promotionLifecycle,
  type ClaimDecision,
  type PromotionLifecycle
} from './rules'

/**
 * Catalogue reads (perks step 9): exactly what the perks pages render, built
 * from explicit column lists so `shared_code`, `shared_image_key`,
 * `notify_email`, `lead_id` and other students' claims never leave here.
 *
 * Listed = lifecycle `active` (D44): drafts, paused, not started and ended
 * promotions are absent from the list and the partner page.
 */

export interface PublicPartner {
  id: number
  slug: string
  name: string
  logoUrl: string
  website: string | null
}

/** One of a partner's profiles (Instagram, Facebook, ...). */
export interface PublicPartnerLink {
  kind: EntityLinkKind
  url: string
}

export interface PublicLocation {
  id: number
  name: string
  address: string
  latitude: number
  longitude: number
  notes: string | null
  /** Null: show `notes` (Portuguese). */
  notesEn: string | null
}

export interface PublicCategory {
  id: number
  slug: string
  namePt: string
  nameEn: string
  icon: string
  sortOrder: number
}

/** A threshold as students see it: points only, never the level's name (D53). */
export interface PublicLevel {
  rank: number
  minPoints: number
}

/** A catalogue card (D52): no student state on it. */
export interface PromotionCard {
  /** `promotions.public_id`: what URLs, the claim API and analytics use. */
  id: string
  title: string
  badge: string
  /** English copy; null falls back to the Portuguese (content_translation). */
  titleEn: string | null
  badgeEn: string | null
  isOnline: boolean
  expiresAt: Date | null
  /** Points needed to unlock it (the level's threshold). */
  minPoints: number
  partner: PublicPartner
  /** Category slugs. */
  categories: string[]
  /** Where it can be used: every partner location, or the chosen ones. */
  locations: PublicLocation[]
  /**
   * Claims left: the cap minus the claims so far and, for a partner pool, no
   * more than its free codes. Null when nothing limits it.
   */
  remaining: number | null
  soldOut: boolean
}

export interface PromotionDetail extends PromotionCard {
  /** The partner's profiles, in the order the icons show. */
  partnerLinks: PublicPartnerLink[]
  /** The partner's photos, in order; cards don't show them (D88). */
  imageUrls: string[]
  /** Markdown. */
  rules: string
  howToRedeem: string
  rulesEn: string | null
  howToRedeemEn: string | null
  startsAt: Date | null
  usesPerStudent: number | null
  lifecycle: PromotionLifecycle
}

const publicPartnerColumns = {
  id: partners.id,
  slug: partners.slug,
  name: partners.name,
  logoUrl: partners.logoUrl,
  website: partners.website
}

const publicLocationColumns = {
  id: partnerLocations.id,
  name: partnerLocations.name,
  address: partnerLocations.address,
  latitude: partnerLocations.latitude,
  longitude: partnerLocations.longitude,
  notes: partnerLocations.notes,
  notesEn: partnerLocations.notesEn
}

interface PromotionRow {
  id: number
  publicId: string
  partnerId: number
  status: PromotionStatus
  title: string
  badge: string
  rules: string
  howToRedeem: string
  titleEn: string | null
  badgeEn: string | null
  rulesEn: string | null
  howToRedeemEn: string | null
  imageUrls: string[]
  isAtAllLocations: boolean
  isOnline: boolean
  startsAt: Date | null
  expiresAt: Date | null
  maxClaims: number | null
  usesPerStudent: number | null
  codeSource: CodeSource
  levelRank: number
  minPoints: number
}

const promotionColumns = {
  id: promotions.id,
  publicId: promotions.publicId,
  partnerId: promotions.partnerId,
  status: promotions.status,
  title: promotions.title,
  badge: promotions.badge,
  rules: promotions.rules,
  howToRedeem: promotions.howToRedeem,
  titleEn: promotions.titleEn,
  badgeEn: promotions.badgeEn,
  rulesEn: promotions.rulesEn,
  howToRedeemEn: promotions.howToRedeemEn,
  imageUrls: promotions.imageUrls,
  isAtAllLocations: promotions.isAtAllLocations,
  isOnline: promotions.isOnline,
  startsAt: promotions.startsAt,
  expiresAt: promotions.expiresAt,
  maxClaims: promotions.maxClaims,
  usesPerStudent: promotions.usesPerStudent,
  codeSource: promotions.codeSource,
  levelRank: levels.rank,
  minPoints: levels.minPoints
}

function selectPromotions() {
  return database()
    .select(promotionColumns)
    .from(promotions)
    .innerJoin(levels, eq(levels.id, promotions.levelId))
}

interface Availability {
  claimCount: number
  /** partner_pool only: unclaimed codes left. */
  freeCodes: number
  remaining: number | null
  soldOut: boolean
}

/** Partners, locations, categories, claim counts and free codes of some promotions. */
async function loadExtras(rows: PromotionRow[]) {
  const promotionIds = rows.map((row) => row.id)
  const partnerIds = [...new Set(rows.map((row) => row.partnerId))]
  if (promotionIds.length === 0) {
    return {
      partnerById: new Map<number, PublicPartner>(),
      locationsOf: () => [] as PublicLocation[],
      categoriesOf: () => [] as string[],
      availabilityOf: (): Availability => ({
        claimCount: 0,
        freeCodes: 0,
        remaining: null,
        soldOut: false
      })
    }
  }

  const [
    partnerRows,
    locationRows,
    chosenLocationRows,
    categoryRows,
    claimCountRows,
    freeCodeRows
  ] = await Promise.all([
    database()
      .select(publicPartnerColumns)
      .from(partners)
      .where(inArray(partners.id, partnerIds)),
    database()
      .select({
        ...publicLocationColumns,
        partnerId: partnerLocations.partnerId
      })
      .from(partnerLocations)
      .where(inArray(partnerLocations.partnerId, partnerIds))
      .orderBy(asc(partnerLocations.id)),
    database()
      .select({
        promotionId: promotionsPartnerLocations.promotionId,
        locationId: promotionsPartnerLocations.locationId
      })
      .from(promotionsPartnerLocations)
      .where(inArray(promotionsPartnerLocations.promotionId, promotionIds)),
    database()
      .select({
        promotionId: promotionsCategories.promotionId,
        slug: categories.slug
      })
      .from(promotionsCategories)
      .innerJoin(categories, eq(categories.id, promotionsCategories.categoryId))
      .where(inArray(promotionsCategories.promotionId, promotionIds))
      .orderBy(asc(categories.sortOrder), asc(categories.id)),
    database()
      .select({ promotionId: claims.promotionId, total: count() })
      .from(claims)
      .where(inArray(claims.promotionId, promotionIds))
      .groupBy(claims.promotionId),
    database()
      .select({ promotionId: partnerCodes.promotionId, total: count() })
      .from(partnerCodes)
      .where(
        and(
          inArray(partnerCodes.promotionId, promotionIds),
          isNull(partnerCodes.claimId)
        )
      )
      .groupBy(partnerCodes.promotionId)
  ])

  const partnerById = new Map(partnerRows.map((row) => [row.id, row]))
  const locationsByPartner = new Map<number, PublicLocation[]>()
  for (const { partnerId, ...location } of locationRows) {
    const list = locationsByPartner.get(partnerId) ?? []
    list.push(location)
    locationsByPartner.set(partnerId, list)
  }
  const chosenByPromotion = new Map<number, Set<number>>()
  for (const { promotionId, locationId } of chosenLocationRows) {
    const set = chosenByPromotion.get(promotionId) ?? new Set<number>()
    set.add(locationId)
    chosenByPromotion.set(promotionId, set)
  }
  const categoriesByPromotion = new Map<number, string[]>()
  for (const { promotionId, slug } of categoryRows) {
    const list = categoriesByPromotion.get(promotionId) ?? []
    list.push(slug)
    categoriesByPromotion.set(promotionId, list)
  }
  const claimCounts = new Map(
    claimCountRows.map((row) => [row.promotionId, row.total])
  )
  const freeCodes = new Map(
    freeCodeRows.map((row) => [row.promotionId, row.total])
  )

  return {
    partnerById,
    locationsOf(row: PromotionRow): PublicLocation[] {
      const all = locationsByPartner.get(row.partnerId) ?? []
      if (row.isAtAllLocations) return all
      const chosen = chosenByPromotion.get(row.id) ?? new Set<number>()
      return all.filter((location) => chosen.has(location.id))
    },
    categoriesOf(row: PromotionRow): string[] {
      return categoriesByPromotion.get(row.id) ?? []
    },
    availabilityOf(row: PromotionRow): Availability {
      const claimCount = claimCounts.get(row.id) ?? 0
      const free = freeCodes.get(row.id) ?? 0
      const limits: number[] = []
      if (row.maxClaims !== null) {
        limits.push(Math.max(0, row.maxClaims - claimCount))
      }
      if (row.codeSource === 'partner_pool') {
        limits.push(free)
      }
      const remaining = limits.length > 0 ? Math.min(...limits) : null
      return {
        claimCount,
        freeCodes: free,
        remaining,
        soldOut: remaining === 0
      }
    }
  }
}

/** The order the icons show in: what students open first. */
const PARTNER_LINK_ORDER: EntityLinkKind[] = [
  'instagram',
  'tiktok',
  'facebook',
  'youtube',
  'x',
  'linkedin'
]

async function loadPartnerLinks(
  partnerId: number
): Promise<PublicPartnerLink[]> {
  const rows = await database()
    .select({ kind: partnerLinks.kind, url: partnerLinks.url })
    .from(partnerLinks)
    .where(eq(partnerLinks.partnerId, partnerId))
  return rows.sort(
    (a, b) =>
      PARTNER_LINK_ORDER.indexOf(a.kind) - PARTNER_LINK_ORDER.indexOf(b.kind)
  )
}

type Extras = Awaited<ReturnType<typeof loadExtras>>

function toCard(row: PromotionRow, extras: Extras): PromotionCard {
  const partner = extras.partnerById.get(row.partnerId)
  if (!partner) throw new Error(`perks: partner ${row.partnerId} not loaded`)
  const { remaining, soldOut } = extras.availabilityOf(row)
  return {
    id: row.publicId,
    title: row.title,
    badge: row.badge,
    titleEn: row.titleEn,
    badgeEn: row.badgeEn,
    isOnline: row.isOnline,
    expiresAt: row.expiresAt,
    minPoints: row.minPoints,
    partner,
    categories: extras.categoriesOf(row),
    locations: extras.locationsOf(row),
    remaining,
    soldOut
  }
}

/** Infinity - Infinity is NaN, which is no answer for a sort. */
const compareEnds = (a: number, b: number) => (a === b ? 0 : a - b)

/**
 * Cards in the order the list shows them: available first, then sold out
 * (greyed, still listed: D52); the soonest to end first; newest last (the
 * rows come oldest first, and the sort is stable).
 */
function sortCards(cards: PromotionCard[]): PromotionCard[] {
  const end = (card: PromotionCard) =>
    card.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY
  return cards.sort(
    (a, b) =>
      Number(a.soldOut) - Number(b.soldOut) || compareEnds(end(a), end(b))
  )
}

async function listedCards(
  now: Date,
  partnerId?: number
): Promise<PromotionCard[]> {
  const rows = (
    await selectPromotions()
      .where(
        partnerId === undefined
          ? eq(promotions.status, 'active')
          : and(
              eq(promotions.status, 'active'),
              eq(promotions.partnerId, partnerId)
            )
      )
      .orderBy(asc(promotions.id))
  ).filter((row) => promotionLifecycle(row, now) === 'active')
  const extras = await loadExtras(rows)
  return sortCards(rows.map((row) => toCard(row, extras)))
}

export interface PromotionList {
  promotions: PromotionCard[]
  /** Every category, for the filter chips, in display order. */
  categories: PublicCategory[]
  /** The thresholds, lowest first, for the points copy. */
  levels: PublicLevel[]
}

/** The `/vantagens` page: every listed promotion, with the filters' data. */
export async function listPromotions(
  now: Date = new Date()
): Promise<PromotionList> {
  const [cards, categoryRows, levelRows] = await Promise.all([
    listedCards(now),
    database()
      .select({
        id: categories.id,
        slug: categories.slug,
        namePt: categories.namePt,
        nameEn: categories.nameEn,
        icon: categories.icon,
        sortOrder: categories.sortOrder
      })
      .from(categories)
      .orderBy(asc(categories.sortOrder), asc(categories.id)),
    database()
      .select({ rank: levels.rank, minPoints: levels.minPoints })
      .from(levels)
      .orderBy(asc(levels.rank))
  ])
  return { promotions: cards, categories: categoryRows, levels: levelRows }
}

/**
 * The partner behind `/vantagens/:parceiro`, which has no page of its own and
 * leads to the list filtered to it. Null for an unknown slug and for a partner
 * with no listed promotion (D74: both get the perks "not found" page).
 */
export async function getListedPartner(
  slug: string,
  now: Date = new Date()
): Promise<PublicPartner | null> {
  const [partner] = await database()
    .select(publicPartnerColumns)
    .from(partners)
    .where(eq(partners.slug, slug))
  if (!partner) return null
  const cards = await listedCards(now, partner.id)
  return cards.length > 0 ? partner : null
}

/** The logged-in student's side of a promotion page. */
export interface PromotionStudentState {
  points: number
  /** Their points count from here (start of the previous six-month window). */
  countsSince: Date
  /** Their claim, if any. A revoked one is never shown as a code (D46). */
  claim: {
    id: number
    createdAt: Date
    revoked: boolean
    redemptionCount: number
    /** Null: unlimited. */
    usesLeft: number | null
  } | null
}

export interface PromotionPage {
  promotion: PromotionDetail
  /** The button (D52, D73): "Usar", "Ver código", locked, sold out, ... */
  decision: ClaimDecision
  /** Null when nobody is logged in. */
  student: PromotionStudentState | null
}

/**
 * `/vantagens/:parceiro/:promocao`. Null when the promotion doesn't exist,
 * belongs to another partner, or isn't listed; a student who claimed it (and
 * wasn't revoked) still reaches it, from their codes.
 */
export async function getPromotionPage(
  partnerSlug: string,
  /** `public_id` */
  promotionId: string,
  now: Date = new Date(),
  userId?: number
): Promise<PromotionPage | null> {
  const [row] = await selectPromotions()
    .innerJoin(partners, eq(partners.id, promotions.partnerId))
    .where(
      and(eq(promotions.publicId, promotionId), eq(partners.slug, partnerSlug))
    )
  if (!row) return null

  const [claim, perkPoints] =
    userId === undefined
      ? [undefined, undefined]
      : await Promise.all([
          database()
            .select({
              id: claims.id,
              createdAt: claims.createdAt,
              revokedAt: claims.revokedAt
            })
            .from(claims)
            .where(
              and(eq(claims.promotionId, row.id), eq(claims.userId, userId))
            )
            .then((rows) => rows[0]),
          getPerkPoints(userId, now)
        ])

  const lifecycle = promotionLifecycle(row, now)
  const keptByClaim = claim !== undefined && claim.revokedAt === null
  if (lifecycle !== 'active' && !keptByClaim) return null

  const [extras, links] = await Promise.all([
    loadExtras([row]),
    loadPartnerLinks(row.partnerId)
  ])
  const card = toCard(row, extras)
  const { claimCount, freeCodes } = extras.availabilityOf(row)

  const decision = claimDecision({
    lifecycle,
    student: perkPoints
      ? { points: perkPoints.points, levelRank: perkPoints.level?.rank ?? null }
      : null,
    hasClaim: claim !== undefined,
    promotion: {
      levelRank: row.levelRank,
      levelMinPoints: row.minPoints,
      maxClaims: row.maxClaims,
      codeSource: row.codeSource
    },
    claimCount,
    hasFreePoolCode: freeCodes > 0
  })

  let student: PromotionStudentState | null = null
  if (perkPoints) {
    let studentClaim: PromotionStudentState['claim'] = null
    if (claim) {
      const [{ total }] = await database()
        .select({ total: count() })
        .from(redemptions)
        .where(eq(redemptions.claimId, claim.id))
      studentClaim = {
        id: claim.id,
        createdAt: claim.createdAt,
        revoked: claim.revokedAt !== null,
        redemptionCount: total,
        usesLeft:
          row.usesPerStudent === null
            ? null
            : Math.max(0, row.usesPerStudent - total)
      }
    }
    student = {
      points: perkPoints.points,
      countsSince: perkPoints.countsSince,
      claim: studentClaim
    }
  }

  return {
    promotion: {
      ...card,
      partnerLinks: links,
      rules: row.rules,
      howToRedeem: row.howToRedeem,
      rulesEn: row.rulesEn,
      howToRedeemEn: row.howToRedeemEn,
      imageUrls: row.imageUrls,
      startsAt: row.startsAt,
      usesPerStudent: row.usesPerStudent,
      lifecycle
    },
    decision,
    student
  }
}

/**
 * How many promotions a gain in perk points just unlocked (the screen after a
 * review, U4 and D53): listed, not sold out, needing more than the student had
 * and no more than they have. Ones they already claimed aren't news.
 */
export async function countNewlyUnlocked(
  userId: number,
  pointsBefore: number,
  pointsAfter: number,
  now: Date = new Date()
): Promise<number> {
  if (pointsAfter <= pointsBefore) return 0
  const [cards, claimed] = await Promise.all([
    listedCards(now),
    database()
      .select({ publicId: promotions.publicId })
      .from(claims)
      .innerJoin(promotions, eq(promotions.id, claims.promotionId))
      .where(eq(claims.userId, userId))
  ])
  const claimedIds = new Set(claimed.map((row) => row.publicId))
  return cards.filter(
    (card) =>
      !card.soldOut &&
      card.minPoints > pointsBefore &&
      card.minPoints <= pointsAfter &&
      !claimedIds.has(card.id)
  ).length
}
