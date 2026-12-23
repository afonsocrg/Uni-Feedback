import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgSchema,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex
} from 'drizzle-orm/pg-core'
import type { EntityLinkKind } from './entityLink'
import { users } from './user'

// Perks: partner promotions students unlock with their points. A student
// UNLOCKS a promotion (enough perk points), CLAIMS it (gets the code) and the
// partner REDEEMS it (confirms a use). Perk points and levels are derived from
// `point_registry`, never stored. Migration 0073; spec in the workspace,
// `prds/perks/data_model.md`.
export const perksSchema = pgSchema('perks')

export const promotionStatusEnum = perksSchema.enum('promotion_status', [
  'draft',
  'active',
  'paused'
])
export type PromotionStatus = (typeof promotionStatusEnum.enumValues)[number]

/**
 * Whose code a student gets: `ours` (a random code in `claims.code`, redeemed
 * through the validation page), `partner_pool` (one of the partner's
 * single-use codes) or `partner_shared` (one code or image for everyone).
 */
export const codeSourceEnum = perksSchema.enum('code_source', [
  'ours',
  'partner_shared',
  'partner_pool'
])
export type CodeSource = (typeof codeSourceEnum.enumValues)[number]

const createdAt = () =>
  timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())

export const partners = perksSchema.table('partners', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique('partners_slug_unique'),
  name: text('name').notNull(),
  /** Square logo on the CDN. */
  logoUrl: text('logo_url').notNull(),
  website: text('website'),
  /** Temporary: one email per redemption, until partner notifications exist. */
  notifyEmail: text('notify_email'),
  /** The lead in the workspace's leads.csv ('B007'). */
  leadId: text('lead_id'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
})

/**
 * A partner's profiles (Instagram, Facebook, ...), one per network, shown as
 * icons on its promotion pages. The website stays in `partners.website`.
 * Migration 0076.
 */
export const partnerLinks = perksSchema.table(
  'partner_links',
  {
    partnerId: integer('partner_id')
      .notNull()
      .references(() => partners.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<EntityLinkKind>().notNull(),
    url: text('url').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (t) => [
    primaryKey({ name: 'partner_links_pk', columns: [t.partnerId, t.kind] }),
    check(
      'partner_links_valid_kind',
      sql`${t.kind} IN ('linkedin', 'x', 'tiktok', 'instagram', 'facebook', 'youtube')`
    ),
    check('partner_links_valid_url', sql`${t.url} LIKE 'https://%'`)
  ]
)

export const partnerLocations = perksSchema.table(
  'partner_locations',
  {
    id: serial('id').primaryKey(),
    partnerId: integer('partner_id')
      .notNull()
      .references(() => partners.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    address: text('address').notNull(),
    latitude: numeric('latitude', {
      precision: 9,
      scale: 6,
      mode: 'number'
    }).notNull(),
    longitude: numeric('longitude', {
      precision: 9,
      scale: 6,
      mode: 'number'
    }).notNull(),
    /** Hours, booking contact. */
    notes: text('notes'),
    /** `notes` in English; null: the page shows the Portuguese. */
    notesEn: text('notes_en'),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (t) => [index('partner_locations_partner_id_idx').on(t.partnerId)]
)

/**
 * Who can redeem for a partner: one row per link handed out. The secret is in
 * the link's fragment and shown once; only its hash is stored.
 */
export const redeemers = perksSchema.table(
  'redeemers',
  {
    id: serial('id').primaryKey(),
    partnerId: integer('partner_id')
      .notNull()
      .references(() => partners.id),
    secretHash: text('secret_hash')
      .notNull()
      .unique('redeemers_secret_hash_unique'),
    /** Shown in "already used (...)" answers: 'Loja Parque das Nações'. */
    label: text('label').notNull(),
    createdAt: createdAt(),
    revokedAt: timestamp('revoked_at', { withTimezone: true })
  },
  (t) => [index('redeemers_partner_id_idx').on(t.partnerId)]
)

export const categories = perksSchema.table('categories', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique('categories_slug_unique'),
  namePt: text('name_pt').notNull(),
  nameEn: text('name_en').notNull(),
  /** A lucide-react icon name. */
  icon: text('icon').notNull(),
  sortOrder: integer('sort_order').notNull().default(0)
})

/** Students only ever see a level as its points, never as "Nível". */
export const levels = perksSchema.table(
  'levels',
  {
    id: serial('id').primaryKey(),
    rank: integer('rank').notNull().unique('levels_rank_unique'),
    /** Internal only ('Nível 1'). */
    name: text('name').notNull(),
    minPoints: integer('min_points').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (t) => [
    check('levels_rank_check', sql`${t.rank} >= 1`),
    check('levels_min_points_check', sql`${t.minPoints} >= 0`)
  ]
)

export const promotions = perksSchema.table(
  'promotions',
  {
    id: serial('id').primaryKey(),
    /** The promotion in URLs and the API; `id` never leaves the server. */
    publicId: text('public_id')
      .notNull()
      .default(sql`left(gen_random_uuid()::text, 8)`),
    partnerId: integer('partner_id')
      .notNull()
      .references(() => partners.id),
    levelId: integer('level_id')
      .notNull()
      .references(() => levels.id),
    status: promotionStatusEnum('status').notNull().default('draft'),
    // What students read
    title: text('title').notNull(),
    /** '-25%', '3 €', 'Grátis', '4 aulas'. */
    badge: text('badge').notNull(),
    /** Markdown. */
    rules: text('rules').notNull(),
    /** One line on the code card. */
    howToRedeem: text('how_to_redeem').notNull(),
    // English copy (migration 0074): null falls back to the Portuguese above.
    titleEn: text('title_en'),
    badgeEn: text('badge_en'),
    rulesEn: text('rules_en'),
    howToRedeemEn: text('how_to_redeem_en'),
    /** Booking page, shop or wa.me link; may contain {code}. */
    actionUrl: text('action_url'),
    /** The promotion page's photos, in order (migration 0077); six at most. */
    imageUrls: text('image_urls').array().notNull().default([]),
    // Where
    /** False: only the locations in mtm_promotions__partner_locations. */
    isAtAllLocations: boolean('is_at_all_locations').notNull().default(true),
    /** No map pin when it has no locations. */
    isOnline: boolean('is_online').notNull().default(false),
    // When
    startsAt: timestamp('starts_at', { withTimezone: true }),
    /** Null: no end. */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    // How many
    /** Null: no cap. Counts claims, whatever the code source. */
    maxClaims: integer('max_claims'),
    /** Null: unlimited. */
    usesPerStudent: integer('uses_per_student').default(1),
    // Whose code
    codeSource: codeSourceEnum('code_source').notNull(),
    sharedCode: text('shared_code'),
    /** Private storage key, served only to students who claimed it. */
    sharedImageKey: text('shared_image_key'),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (t) => [
    uniqueIndex('promotions_public_id_idx').on(t.publicId),
    index('promotions_partner_id_idx').on(t.partnerId),
    index('promotions_level_id_idx').on(t.levelId),
    check(
      'promotions_max_claims_check',
      sql`${t.maxClaims} IS NULL OR ${t.maxClaims} >= 1`
    ),
    check(
      'promotions_uses_per_student_check',
      sql`${t.usesPerStudent} IS NULL OR ${t.usesPerStudent} >= 1`
    ),
    check(
      'promotions_dates_check',
      sql`${t.startsAt} IS NULL OR ${t.expiresAt} IS NULL OR ${t.startsAt} < ${t.expiresAt}`
    ),
    check(
      'promotions_image_urls_check',
      sql`cardinality(${t.imageUrls}) <= 6 AND array_position(${t.imageUrls}, NULL) IS NULL`
    ),
    // A shared code or image only on partner_shared, which must have one.
    check(
      'promotions_shared_check',
      sql`CASE WHEN ${t.codeSource} = 'partner_shared'
        THEN ${t.sharedCode} IS NOT NULL OR ${t.sharedImageKey} IS NOT NULL
        ELSE ${t.sharedCode} IS NULL AND ${t.sharedImageKey} IS NULL END`
    )
  ]
)

export const promotionsPartnerLocations = perksSchema.table(
  'mtm_promotions__partner_locations',
  {
    promotionId: integer('promotion_id')
      .notNull()
      .references(() => promotions.id, { onDelete: 'cascade' }),
    locationId: integer('location_id')
      .notNull()
      .references(() => partnerLocations.id, { onDelete: 'cascade' })
  },
  (t) => [
    primaryKey({ columns: [t.promotionId, t.locationId] }),
    index('mtm_promotions__partner_locations_location_id_idx').on(t.locationId)
  ]
)

export const promotionsCategories = perksSchema.table(
  'mtm_promotions__categories',
  {
    promotionId: integer('promotion_id')
      .notNull()
      .references(() => promotions.id, { onDelete: 'cascade' }),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' })
  },
  (t) => [
    primaryKey({ columns: [t.promotionId, t.categoryId] }),
    index('mtm_promotions__categories_category_id_idx').on(t.categoryId)
  ]
)

/** One per student per promotion, for good. Revoked by hand (farming). */
export const claims = perksSchema.table(
  'claims',
  {
    id: serial('id').primaryKey(),
    promotionId: integer('promotion_id')
      .notNull()
      .references(() => promotions.id),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    /** Our 6-character code, only for code_source = ours. */
    code: text('code').unique('claims_code_unique'),
    /** When the student got it: the main metric. */
    createdAt: createdAt(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedReason: text('revoked_reason')
  },
  (t) => [
    unique('claims_promotion_id_user_id_unique').on(t.promotionId, t.userId),
    index('claims_user_id_idx').on(t.userId),
    check(
      'claims_code_check',
      sql`${t.code} IS NULL OR char_length(${t.code}) = 6`
    )
  ]
)

/** partner_pool: the partner's single-use codes; claimId set when handed out. */
export const partnerCodes = perksSchema.table(
  'partner_codes',
  {
    id: serial('id').primaryKey(),
    promotionId: integer('promotion_id')
      .notNull()
      .references(() => promotions.id),
    /** As the partner sent it. */
    code: text('code').notNull(),
    claimId: integer('claim_id')
      .references(() => claims.id)
      .unique('partner_codes_claim_id_unique'),
    createdAt: createdAt()
  },
  (t) => [
    unique('partner_codes_promotion_id_code_unique').on(t.promotionId, t.code),
    index('partner_codes_promotion_id_free_idx')
      .on(t.promotionId, t.id)
      .where(sql`${t.claimId} IS NULL`)
  ]
)

/** One per confirmed use, only for code_source = ours. */
export const redemptions = perksSchema.table(
  'redemptions',
  {
    id: serial('id').primaryKey(),
    claimId: integer('claim_id')
      .notNull()
      .references(() => claims.id),
    /** Who redeemed it (the store or person). */
    redeemerId: integer('redeemer_id')
      .notNull()
      .references(() => redeemers.id),
    /** When it was confirmed. */
    createdAt: createdAt()
  },
  (t) => [
    index('redemptions_claim_id_idx').on(t.claimId),
    index('redemptions_redeemer_id_idx').on(t.redeemerId)
  ]
)

export type Partner = typeof partners.$inferSelect
export type NewPartner = typeof partners.$inferInsert
export type PartnerLocation = typeof partnerLocations.$inferSelect
export type Redeemer = typeof redeemers.$inferSelect
export type Category = typeof categories.$inferSelect
export type Level = typeof levels.$inferSelect
export type Promotion = typeof promotions.$inferSelect
export type NewPromotion = typeof promotions.$inferInsert
export type Claim = typeof claims.$inferSelect
export type PartnerCode = typeof partnerCodes.$inferSelect
export type Redemption = typeof redemptions.$inferSelect
