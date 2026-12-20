import {
  index,
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp
} from 'drizzle-orm/pg-core'
import { users } from './user'

/**
 * Every point source the app knows. Points are perk currency, so a source
 * outside this list is flagged by the perks checks (C11): add new sources here.
 */
export const KNOWN_POINT_SOURCE_TYPES = [
  'submit_feedback',
  'referral',
  'referral_bonus',
  'bonus'
] as const

export type PointSourceType = (typeof KNOWN_POINT_SOURCE_TYPES)[number]

export const pointSourceTypeEnum = pgEnum(
  'point_source_type',
  KNOWN_POINT_SOURCE_TYPES
)

export const pointRegistry = pgTable(
  'point_registry',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    amount: integer('amount').notNull(),
    sourceType: pointSourceTypeEnum('source_type').notNull(),
    referenceId: integer('reference_id'),
    comment: text('comment'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
  },
  // Perk points sum a student's points over a date window.
  (t) => [
    index('point_registry_user_id_created_at_idx').on(t.userId, t.createdAt)
  ]
)

export type PointRegistry = typeof pointRegistry.$inferSelect
export type NewPointRegistry = typeof pointRegistry.$inferInsert
