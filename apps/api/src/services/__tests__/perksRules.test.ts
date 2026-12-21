import { perks } from '@uni-feedback/db'
import {
  extractPerkCode,
  formatPerkCode,
  generatePerkCode,
  normalizePerkCode,
  PERK_CODE_ALPHABET
} from '@uni-feedback/utils'
import { describe, expect, it } from 'vitest'

/** Perks rules, pure (perks D44: the lifecycle and both checks are tested). */

const {
  claimDecision,
  levelFor,
  nextLevelFor,
  promotionLifecycle,
  redeemDecision
} = perks
type ClaimFacts = perks.ClaimFacts
type RedeemFacts = perks.RedeemFacts

const now = new Date('2027-02-10T12:00:00Z')
const before = new Date('2027-01-01T00:00:00Z')
const after = new Date('2027-03-01T00:00:00Z')

describe('promotionLifecycle', () => {
  it.each([
    ['draft', null, null, 'draft'],
    ['active', null, null, 'active'],
    ['paused', null, null, 'paused'],
    ['active', after, null, 'not_started'],
    ['paused', after, null, 'not_started'],
    ['draft', after, null, 'draft'],
    ['active', before, after, 'active'],
    ['active', null, before, 'ended'],
    ['paused', null, before, 'ended'],
    ['draft', null, before, 'ended'],
    ['active', null, now, 'ended'],
    ['active', now, null, 'active']
  ] as const)(
    'status %s, starts %s, expires %s: %s',
    (status, startsAt, expiresAt, expected) => {
      expect(promotionLifecycle({ status, startsAt, expiresAt }, now)).toBe(
        expected
      )
    }
  )
})

describe('levels', () => {
  const levels = [
    { id: 2, rank: 2, minPoints: 150 },
    { id: 1, rank: 1, minPoints: 40 }
  ]

  it.each([
    [0, null, 1],
    [39, null, 1],
    [40, 1, 2],
    [149, 1, 2],
    [150, 2, null],
    [1000, 2, null]
  ])('%i points: level %s, next %s', (points, rank, nextRank) => {
    expect(levelFor(points, levels)?.rank ?? null).toBe(rank)
    expect(nextLevelFor(points, levels)?.rank ?? null).toBe(nextRank)
  })

  it('has no level without levels', () => {
    expect(levelFor(500, [])).toBeNull()
  })
})

describe('claimDecision', () => {
  const base: ClaimFacts = {
    lifecycle: 'active',
    student: { points: 60, levelRank: 1 },
    hasClaim: false,
    promotion: {
      levelRank: 1,
      levelMinPoints: 40,
      maxClaims: null,
      codeSource: 'ours'
    },
    claimCount: 0,
    hasFreePoolCode: false
  }
  const promo = (p: Partial<ClaimFacts['promotion']>) => ({
    promotion: { ...base.promotion, ...p }
  })

  it.each<[string, Partial<ClaimFacts>, ReturnType<typeof claimDecision>]>([
    ['can claim', {}, { result: 'can_claim' }],
    ['already claimed', { hasClaim: true }, { result: 'claimed' }],
    [
      'already claimed, even when ended',
      { hasClaim: true, lifecycle: 'ended' },
      { result: 'claimed' }
    ],
    ['ended', { lifecycle: 'ended' }, { result: 'ended' }],
    ['paused', { lifecycle: 'paused' }, { result: 'unavailable' }],
    ['draft', { lifecycle: 'draft' }, { result: 'unavailable' }],
    ['not started', { lifecycle: 'not_started' }, { result: 'unavailable' }],
    [
      'cap reached',
      { ...promo({ maxClaims: 30 }), claimCount: 30 },
      { result: 'sold_out' }
    ],
    [
      'one left under the cap',
      { ...promo({ maxClaims: 30 }), claimCount: 29 },
      { result: 'can_claim' }
    ],
    [
      'pool empty',
      { ...promo({ codeSource: 'partner_pool' }), hasFreePoolCode: false },
      { result: 'sold_out' }
    ],
    [
      'pool has a code',
      { ...promo({ codeSource: 'partner_pool' }), hasFreePoolCode: true },
      { result: 'can_claim' }
    ],
    [
      'sold out shows before login',
      { student: null, ...promo({ maxClaims: 1 }), claimCount: 1 },
      { result: 'sold_out' }
    ],
    ['logged out', { student: null }, { result: 'login_required' }],
    [
      'below the first level',
      { student: { points: 25, levelRank: null } },
      { result: 'locked', pointsNeeded: 15 }
    ],
    [
      'level 1 on a level 2 promotion',
      {
        student: { points: 100, levelRank: 1 },
        ...promo({ levelRank: 2, levelMinPoints: 150 })
      },
      { result: 'locked', pointsNeeded: 50 }
    ],
    [
      'level 2 on a level 1 promotion',
      { student: { points: 200, levelRank: 2 } },
      { result: 'can_claim' }
    ]
  ])('%s', (_, facts, expected) => {
    expect(claimDecision({ ...base, ...facts })).toEqual(expected)
  })
})

describe('redeemDecision', () => {
  const partnerId = 7
  const promotion: NonNullable<RedeemFacts['claim']>['promotion'] = {
    partnerId,
    codeSource: 'ours',
    status: 'active',
    startsAt: null,
    expiresAt: null,
    usesPerStudent: 1,
    title: '5% no traje completo'
  }
  const firstUse = {
    createdAt: new Date('2027-02-01T14:32:00Z'),
    redeemerLabel: 'Campo Grande'
  }
  const secondUse = {
    createdAt: new Date('2027-02-08T10:00:00Z'),
    redeemerLabel: 'Parque das Nações'
  }
  const base: RedeemFacts = {
    redeemer: { partnerId, revokedAt: null },
    claim: { revokedAt: null, promotion, redemptions: [] },
    now
  }
  const claim = (c: Partial<NonNullable<RedeemFacts['claim']>>) => ({
    claim: { ...base.claim!, ...c }
  })
  const promo = (p: Partial<typeof promotion>) =>
    claim({ promotion: { ...promotion, ...p } })

  it.each<[string, Partial<RedeemFacts>, ReturnType<typeof redeemDecision>]>([
    [
      'valid, first use',
      {},
      {
        result: 'valid',
        title: '5% no traje completo',
        useNumber: 1,
        usesPerStudent: 1,
        lastUse: null
      }
    ],
    ['bad secret', { redeemer: null }, { result: 'invalid' }],
    [
      'revoked link',
      { redeemer: { partnerId, revokedAt: before } },
      { result: 'invalid' }
    ],
    ['unknown code', { claim: null }, { result: 'invalid' }],
    [
      "another partner's code",
      { redeemer: { partnerId: 8, revokedAt: null } },
      { result: 'invalid' }
    ],
    [
      'a partner pool claim',
      promo({ codeSource: 'partner_pool' }),
      { result: 'invalid' }
    ],
    ['revoked claim', claim({ revokedAt: before }), { result: 'revoked' }],
    [
      'used up',
      claim({ redemptions: [firstUse] }),
      {
        result: 'used_up',
        lastUse: { at: firstUse.createdAt, where: 'Campo Grande' }
      }
    ],
    [
      'used up shows before ended',
      claim({
        redemptions: [firstUse],
        promotion: { ...promotion, expiresAt: before }
      }),
      {
        result: 'used_up',
        lastUse: { at: firstUse.createdAt, where: 'Campo Grande' }
      }
    ],
    ['ended', promo({ expiresAt: before }), { result: 'ended' }],
    ['draft', promo({ status: 'draft' }), { result: 'invalid' }],
    [
      'paused still redeems',
      promo({ status: 'paused' }),
      {
        result: 'valid',
        title: '5% no traje completo',
        useNumber: 1,
        usesPerStudent: 1,
        lastUse: null
      }
    ],
    [
      'class 3 of 4, with the last use',
      claim({
        redemptions: [secondUse, firstUse],
        promotion: { ...promotion, usesPerStudent: 4 }
      }),
      {
        result: 'valid',
        title: '5% no traje completo',
        useNumber: 3,
        usesPerStudent: 4,
        lastUse: { at: secondUse.createdAt, where: 'Parque das Nações' }
      }
    ],
    [
      'uses lowered after claiming: read now (D68)',
      claim({
        redemptions: [firstUse, secondUse],
        promotion: { ...promotion, usesPerStudent: 2 }
      }),
      {
        result: 'used_up',
        lastUse: { at: secondUse.createdAt, where: 'Parque das Nações' }
      }
    ],
    [
      'unlimited uses',
      claim({
        redemptions: [firstUse, secondUse],
        promotion: { ...promotion, usesPerStudent: null }
      }),
      {
        result: 'valid',
        title: '5% no traje completo',
        useNumber: 3,
        usesPerStudent: null,
        lastUse: { at: secondUse.createdAt, where: 'Parque das Nações' }
      }
    ]
  ])('%s', (_, facts, expected) => {
    expect(redeemDecision({ ...base, ...facts })).toEqual(expected)
  })
})

describe('perk codes', () => {
  it('generates 6 characters from the alphabet', () => {
    for (let i = 0; i < 200; i++) {
      const code = generatePerkCode()
      expect(code).toHaveLength(6)
      expect([...code].every((c) => PERK_CODE_ALPHABET.includes(c))).toBe(true)
    }
  })

  it('uses every character of the alphabet', () => {
    const seen = new Set(Array.from({ length: 300 }, generatePerkCode).join(''))
    expect(seen.size).toBe(PERK_CODE_ALPHABET.length)
  })

  it.each([
    ['7K3P2M', '7K3P2M'],
    ['7k3-p2m', '7K3P2M'],
    [' 7K3 P2M ', '7K3P2M'],
    ['7K3P2', null],
    ['7K3P2MM', null],
    ['7K3P0M', null],
    ['7K3PIM', null],
    ['7K3P2!', null],
    ['', null]
  ])('normalizes %j to %j', (input, expected) => {
    expect(normalizePerkCode(input)).toBe(expected)
  })

  it('formats as 3-3', () => {
    expect(formatPerkCode('7K3P2M')).toBe('7K3-P2M')
  })
})

describe('extractPerkCode (what the partner page scanner read)', () => {
  it.each([
    ['7K3P2M', '7K3P2M'],
    [' 7k3-p2m\n', '7K3P2M'],
    ['https://uni-feedback.com/r/7K3P2M', '7K3P2M'],
    ['https://uni-feedback.com/r/7K3-P2M?x=1', '7K3P2M'],
    ['Code: 7K3-P2M', '7K3P2M'],
    ['https://uni-feedback.com/vantagens', null],
    ['', null]
  ])('%j -> %j', (text, expected) => {
    expect(extractPerkCode(text)).toBe(expected)
  })
})
