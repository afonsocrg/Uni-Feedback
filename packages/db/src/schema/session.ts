import { integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core'
import { users } from './user'

export const sessions = pgTable('sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  accessTokenHash: text('access_token_hash').notNull().unique(),
  refreshTokenHash: text('refresh_token_hash').notNull().unique(),
  // The previous refresh token, still accepted for a short grace window after
  // rotation so that two refreshes racing with the same token don't log out.
  previousRefreshTokenHash: text('previous_refresh_token_hash'),
  refreshRotatedAt: timestamp('refresh_rotated_at', { withTimezone: true }),
  // When the current access token stops being accepted (short, ~15 minutes).
  accessExpiresAt: timestamp('access_expires_at', {
    withTimezone: true
  }).notNull(),
  // When the session itself ends: refreshes are refused after this.
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow()
})

export type Session = typeof sessions.$inferSelect
export type NewSession = typeof sessions.$inferInsert
