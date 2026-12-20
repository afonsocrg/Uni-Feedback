import { database, perks } from '@uni-feedback/db'
import { redeemers } from '@uni-feedback/db/schema'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { createPartner, createPromotion } from '../../../test/helpers'
import { cleanAllTables, withTestDb } from '../../../test/setup'

/** Perks admin, run from scripts/perks.ts (D45). */
describe('perks admin', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  it('creates a redeemer whose link checks codes, and revokes it', async () => {
    await withTestDb(async () => {
      const partner = await createPartner({ slug: 'keep' })
      const { redeemer, secret } = await perks.createRedeemer(
        'keep',
        ' Entrecampos '
      )

      expect(redeemer.label).toBe('Entrecampos')
      expect(redeemer.partnerId).toBe(partner.id)
      expect(redeemer.secretHash).toBe(perks.hashRedeemerSecret(secret))
      expect(perks.validationLink('https://uni-feedback.com/', secret)).toBe(
        `https://uni-feedback.com/vantagens/validar#${secret}`
      )

      await perks.revokeRedeemer(redeemer.id)
      const again = await perks.revokeRedeemer(redeemer.id)
      const [row] = await database()
        .select()
        .from(redeemers)
        .where(eq(redeemers.id, redeemer.id))
      expect(row.revokedAt).not.toBeNull()
      expect(again.revokedAt).toEqual(row.revokedAt)
    })
  })

  it('refuses an unknown partner or an empty label', async () => {
    await withTestDb(async () => {
      await createPartner({ slug: 'keep' })
      await expect(perks.createRedeemer('nope', 'Loja')).rejects.toThrow('nope')
      await expect(perks.createRedeemer('keep', '  ')).rejects.toThrow('label')
    })
  })

  it('parses a code file', () => {
    expect(
      perks.parsePartnerCodes('code\nEH-1\r\n EH-2 ,x\n\nEH-1\nEH-3;y\n')
    ).toEqual(['EH-1', 'EH-2', 'EH-3'])
  })

  it('imports pool codes, dry run first, skipping those already listed', async () => {
    await withTestDb(async () => {
      const promotion = await createPromotion({ codeSource: 'partner_pool' })

      const dry = await perks.importPartnerCodes(promotion.id, ['A', 'B'], {
        apply: false
      })
      expect(dry).toMatchObject({ added: 2, alreadyListed: 0, free: 0 })

      await perks.importPartnerCodes(promotion.id, ['A', 'B'], { apply: true })
      const second = await perks.importPartnerCodes(promotion.id, ['B', 'C'], {
        apply: true
      })
      expect(second).toMatchObject({ added: 1, alreadyListed: 1, free: 3 })
    })
  })

  it('refuses codes for a promotion that is not a partner pool', async () => {
    await withTestDb(async () => {
      const promotion = await createPromotion({ codeSource: 'ours' })
      await expect(
        perks.importPartnerCodes(promotion.id, ['A'], { apply: true })
      ).rejects.toThrow('not partner_pool')
    })
  })
})
