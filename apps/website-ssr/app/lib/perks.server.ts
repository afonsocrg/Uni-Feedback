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

/** `/vantagens/:parceiro`; null renders the perks "not found" page (D74). */
export async function loadPerksPartner(slug: string, lang: Lang) {
  const page = await perks.getPartnerPage(slug)
  if (!page) return null
  return {
    partner: page.partner,
    locations: page.locations.map((location) =>
      localizeLocation(lang, location)
    ),
    promotions: page.promotions.map((card) => localizeCard(lang, card))
  }
}

export type PerkPartnerPage = NonNullable<
  Awaited<ReturnType<typeof loadPerksPartner>>
>

/**
 * `/vantagens/:parceiro/:promocao`; null renders the perks "not found" page.
 * A malformed id is null too.
 */
export async function loadPerksPromotion(
  request: Request,
  lang: Lang,
  partnerSlug: string,
  promotionIdParam: string
) {
  const promotionId = Number(promotionIdParam)
  if (!Number.isSafeInteger(promotionId) || promotionId <= 0) return null
  const userId = await getCurrentUserId(request)
  const page = await perks.getPromotionPage(
    partnerSlug,
    promotionId,
    new Date(),
    userId ?? undefined
  )
  if (!page) return null
  const { rules, rulesEn, howToRedeem, howToRedeemEn, ...promotion } =
    page.promotion
  return {
    ...page,
    promotion: {
      ...localizeCard(lang, promotion),
      startsAt: promotion.startsAt,
      usesPerStudent: promotion.usesPerStudent,
      lifecycle: promotion.lifecycle,
      rules: localizeLongText(lang, rules, rulesEn),
      howToRedeem: localizeLongText(lang, howToRedeem, howToRedeemEn)
    }
  }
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
