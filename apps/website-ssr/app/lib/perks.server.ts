import { perks } from '@uni-feedback/db'
import type { Lang } from '~/i18n/config'
import {
  localizeLocation,
  localizeLongText,
  localizeShortCopy
} from '~/utils/perksContent'
import { getCurrentUserId } from './auth.server'

/**
 * Loaders of the perks pages (perks P9): they call the shared catalogue reads
 * in `@uni-feedback/db` directly, server-side, and hand the page its copy in
 * the page's language (Portuguese fallback). The API only takes the writes
 * (claim, validation) and the private image.
 */

/**
 * Whether to link to the perks pages (D77), from this server's environment.
 * Components read it with `useShowPerksEntryPoints`.
 */
export function perksEntryPointsOn(): boolean {
  return process.env.SHOW_PERKS_ENTRY_POINTS === 'true'
}

function localizeCard(lang: Lang, card: perks.PromotionCard) {
  return {
    ...localizeShortCopy(lang, card),
    locations: card.locations.map((location) =>
      localizeLocation(lang, location)
    )
  }
}

export type PerkCard = ReturnType<typeof localizeCard>

/** The logged-in student's perk points, or null when nobody is logged in. */
async function studentPoints(request: Request) {
  const userId = await getCurrentUserId(request)
  if (userId === null) return null
  const points = await perks.getPerkPoints(userId)
  return {
    points: points.points,
    countsSince: points.countsSince,
    nextMinPoints: points.nextLevel?.minPoints ?? null
  }
}

/** `/vantagens`: every listed promotion, filters' data, the student's points. */
export async function loadPerksList(request: Request, lang: Lang) {
  const [list, student] = await Promise.all([
    perks.listPromotions(),
    studentPoints(request)
  ])
  return {
    promotions: list.promotions.map((card) => localizeCard(lang, card)),
    categories: list.categories.map(({ namePt, nameEn, ...category }) => ({
      ...category,
      name: lang === 'en' ? nameEn : namePt
    })),
    levels: list.levels,
    student
  }
}

/**
 * `/vantagens/:parceiro/:promocao`; null renders the perks "not found" page.
 */
export async function loadPerksPromotion(
  request: Request,
  lang: Lang,
  partnerSlug: string,
  promotionId: string
) {
  const userId = await getCurrentUserId(request)
  const [page, list] = await Promise.all([
    perks.getPromotionPage(
      partnerSlug,
      promotionId,
      new Date(),
      userId ?? undefined
    ),
    perks.listPromotions()
  ])
  if (!page) return null
  const { rules, rulesEn, howToRedeem, howToRedeemEn, ...promotion } =
    page.promotion
  return {
    ...page,
    promotion: {
      ...localizeCard(lang, promotion),
      partnerLinks: promotion.partnerLinks,
      imageUrls: promotion.imageUrls,
      startsAt: promotion.startsAt,
      usesPerStudent: promotion.usesPerStudent,
      lifecycle: promotion.lifecycle,
      rules: localizeLongText(lang, rules, rulesEn),
      howToRedeem: localizeLongText(lang, howToRedeem, howToRedeemEn)
    },
    related: relatedPromotions(list.promotions, promotion).map((card) =>
      localizeCard(lang, card)
    )
  }
}

/**
 * The perks at the bottom of a promotion page (three on phones, the first
 * two side by side on wider screens) (Afonso, 2026-12-21): the same
 * partner's first, then the same category's, then any other, in the list's
 * order. Only ones a student can still get.
 */
export function relatedPromotions(
  all: perks.PromotionCard[],
  current: Pick<perks.PromotionCard, 'id' | 'partner' | 'categories'>,
  limit = 3
): perks.PromotionCard[] {
  const closeness = (card: perks.PromotionCard) =>
    card.partner.slug === current.partner.slug
      ? 2
      : card.categories.some((slug) => current.categories.includes(slug))
        ? 1
        : 0
  return all
    .filter((card) => card.id !== current.id && !card.soldOut)
    .map((card, position) => ({ card, position, rank: closeness(card) }))
    .sort((a, b) => b.rank - a.rank || a.position - b.position)
    .slice(0, limit)
    .map(({ card }) => card)
}

export type PerkPromotionPage = NonNullable<
  Awaited<ReturnType<typeof loadPerksPromotion>>
>

/**
 * `/vantagens/como-funciona`: the thresholds, the date points count from
 * and, when logged in, the student's perk points.
 */
export async function loadPerksHow(request: Request) {
  const [levels, student] = await Promise.all([
    perks.getLevels(),
    studentPoints(request)
  ])
  return {
    thresholds: levels.map((level) => level.minPoints),
    countsSince: perks.perkWindowStart(new Date()),
    points: student?.points ?? null
  }
}

/** `/pontos`: the thresholds, lowest first; none while the links are off. */
export async function loadPerkThresholds(): Promise<number[]> {
  if (!perksEntryPointsOn()) return []
  return (await perks.getLevels()).map((level) => level.minPoints)
}

/**
 * The giveaway page's partners (U5): every listed promotion a student can
 * still get; none while the links are off.
 */
export async function loadGiveawayPerks(lang: Lang): Promise<PerkCard[]> {
  if (!perksEntryPointsOn()) return []
  const { promotions } = await perks.listPromotions()
  return promotions
    .filter((card) => !card.soldOut)
    .map((card) => localizeCard(lang, card))
}
