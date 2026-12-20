import { perks } from '@uni-feedback/db'
import { getCurrentUserId } from './auth.server'

/**
 * Loaders of the perks pages (perks P9): they call the shared catalogue reads
 * in `@uni-feedback/db` directly, server-side. The API only takes the writes
 * (claim, validation) and the private image.
 */

/** The logged-in student's perk points, or null when nobody is logged in. */
async function studentPoints(request: Request) {
  const userId = await getCurrentUserId(request)
  if (userId === null) return { userId, points: null }
  const points = await perks.getPerkPoints(userId)
  return {
    userId,
    points: {
      points: points.points,
      countsSince: points.countsSince,
      nextMinPoints: points.nextLevel?.minPoints ?? null
    }
  }
}

/** `/vantagens`: every listed promotion, filters' data, the student's points. */
export async function loadPerksList(request: Request) {
  const [list, student] = await Promise.all([
    perks.listPromotions(),
    studentPoints(request)
  ])
  return { ...list, student: student.points }
}

/** `/vantagens/:parceiro`; null renders the perks "not found" page (D74). */
export async function loadPerksPartner(slug: string) {
  return perks.getPartnerPage(slug)
}

/**
 * `/vantagens/:parceiro/:promocao`; null renders the perks "not found" page.
 * A malformed id is null too.
 */
export async function loadPerksPromotion(
  request: Request,
  partnerSlug: string,
  promotionIdParam: string
) {
  const promotionId = Number(promotionIdParam)
  if (!Number.isSafeInteger(promotionId) || promotionId <= 0) return null
  const userId = await getCurrentUserId(request)
  return perks.getPromotionPage(
    partnerSlug,
    promotionId,
    new Date(),
    userId ?? undefined
  )
}
