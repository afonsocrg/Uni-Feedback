import { describe, expect, it } from 'vitest'
import { formatLisbonDateTime, perkRedemptionEmail } from '../perkEmails'

describe('perk emails', () => {
  it('formats the time in Lisbon, summer and winter', () => {
    expect(formatLisbonDateTime(new Date('2026-12-20T15:42:00Z'))).toBe(
      '20/12/2026 às 15:42'
    )
    expect(formatLisbonDateTime(new Date('2027-07-01T08:05:00Z'))).toBe(
      '01/07/2027 às 09:05'
    )
  })

  it('names the promotion, the code and who confirmed it, without em dashes', () => {
    const email = perkRedemptionEmail({
      redemptionId: 1,
      notifyEmail: 'loja@example.com',
      partnerName: 'TIN',
      promotionTitle: 'Inscrição grátis no TIN',
      partnerSlug: 'tin',
      code: 'ABC234',
      redeemerLabel: 'Loja Saldanha',
      redeemedAt: new Date('2026-12-20T15:42:00Z'),
      studentId: 7,
      studentEmail: 'aluna@example.com',
      useNumber: 1,
      usesPerStudent: 1
    })

    expect(email.subject).toBe(
      'Uni Feedback: código ABC-234 usado (Inscrição grátis no TIN)'
    )
    expect(email.text).not.toContain('aluna@example.com')
    expect(email.text).toContain('Código: ABC-234')
    expect(email.text).toContain('Quando: 20/12/2026 às 15:42')
    expect(email.text).toContain('Confirmado por: Loja Saldanha')
    for (const part of [email.subject, email.text, email.html]) {
      expect(part).not.toContain('—')
    }
  })
})
