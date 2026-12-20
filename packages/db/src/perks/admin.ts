import { and, count, eq, isNull } from 'drizzle-orm'
import { database } from '../context'
import { partnerCodes, partners, promotions, redeemers } from '../schema'
import { createRedeemerSecret, hashRedeemerSecret } from './redeem'

/**
 * Admin for perks, run by hand through `apps/api/src/scripts/perks.ts` (perks
 * D45: no admin UI in v1). Everything else (partners, promotions) is a SQL
 * file per partner, from the workspace template.
 */

/** The link a partner opens to check and confirm codes. */
export function validationLink(websiteUrl: string, secret: string): string {
  return `${websiteUrl.replace(/\/$/, '')}/vantagens/validar#${secret}`
}

/**
 * Create a redeemer (one validation link) for a partner. Returns the plain
 * secret: it is shown once and never stored.
 */
export async function createRedeemer(partnerSlug: string, label: string) {
  const [partner] = await database()
    .select({ id: partners.id, name: partners.name })
    .from(partners)
    .where(eq(partners.slug, partnerSlug))
  if (!partner) throw new Error(`No partner with slug "${partnerSlug}"`)
  if (!label.trim()) throw new Error('A label is required (e.g. the store)')

  const secret = createRedeemerSecret()
  const [redeemer] = await database()
    .insert(redeemers)
    .values({
      partnerId: partner.id,
      label: label.trim(),
      secretHash: hashRedeemerSecret(secret)
    })
    .returning()
  return { partner, redeemer, secret }
}

/** Revoke a redeemer: its link stops working at once. Idempotent. */
export async function revokeRedeemer(redeemerId: number) {
  const [redeemer] = await database()
    .select()
    .from(redeemers)
    .where(eq(redeemers.id, redeemerId))
  if (!redeemer) throw new Error(`No redeemer ${redeemerId}`)
  if (redeemer.revokedAt) return redeemer
  const [revoked] = await database()
    .update(redeemers)
    .set({ revokedAt: new Date() })
    .where(eq(redeemers.id, redeemerId))
    .returning()
  return revoked
}

/**
 * Codes from a partner's file: one per line, trimmed; blank lines and a
 * `code` header dropped; duplicates within the file kept once.
 */
export function parsePartnerCodes(text: string): string[] {
  const codes = text
    .split(/\r?\n/)
    .map((line) => line.split(/[,;\t]/)[0].trim())
    .filter((code) => code && code.toLowerCase() !== 'code')
  return [...new Set(codes)]
}

/**
 * Add a partner's codes to a `partner_pool` promotion. Codes already listed
 * are skipped. With `apply: false` nothing is written (dry run).
 */
export async function importPartnerCodes(
  promotionId: number,
  codes: string[],
  { apply }: { apply: boolean }
) {
  const [promotion] = await database()
    .select({ codeSource: promotions.codeSource, title: promotions.title })
    .from(promotions)
    .where(eq(promotions.id, promotionId))
  if (!promotion) throw new Error(`No promotion ${promotionId}`)
  if (promotion.codeSource !== 'partner_pool') {
    throw new Error(
      `Promotion ${promotionId} is ${promotion.codeSource}, not partner_pool`
    )
  }

  const existing = new Set(
    (
      await database()
        .select({ code: partnerCodes.code })
        .from(partnerCodes)
        .where(eq(partnerCodes.promotionId, promotionId))
    ).map((row) => row.code)
  )
  const toAdd = codes.filter((code) => !existing.has(code))
  if (apply && toAdd.length > 0) {
    await database()
      .insert(partnerCodes)
      .values(toAdd.map((code) => ({ promotionId, code })))
      .onConflictDoNothing()
  }

  const [{ free }] = await database()
    .select({ free: count() })
    .from(partnerCodes)
    .where(
      and(
        eq(partnerCodes.promotionId, promotionId),
        isNull(partnerCodes.claimId)
      )
    )
  return {
    title: promotion.title,
    added: toAdd.length,
    alreadyListed: codes.length - toAdd.length,
    /** Free codes now (before the import on a dry run). */
    free
  }
}
