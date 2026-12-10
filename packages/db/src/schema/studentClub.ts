import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp
} from 'drizzle-orm/pg-core'

export const studentClubs = pgTable('student_clubs', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  shortName: text('short_name').notNull(),
  slug: text('slug').notNull(),
  type: text('type').notNull().default('club'), // 'union', 'degree_club' or 'club'

  // Images
  logo: text('logo'), // square logo
  banner: text('banner'), // wide header image
  logoHorizontal: text('logo_horizontal'), // for carousel/partner lists

  // Content
  description: text('description'),

  // Socials
  website: text('website'),
  instagram: text('instagram'),
  linkedin: text('linkedin'),
  twitter: text('twitter'),
  facebook: text('facebook'),
  email: text('email'),
  discord: text('discord'),

  // Schools and degrees: `mtm_student_clubs__simges_units` and `mtm_student_clubs__degrees`
  // (studentClubLink.ts). The old faculty_id, degree_id and institution columns go in 0072.
  notes: text('notes'), // contact caveats, for outreach

  // Metadata
  sortOrder: integer('sort_order').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  isPartner: boolean('is_partner').notNull().default(false), // shown on the site as a partner
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
})

export type StudentClub = typeof studentClubs.$inferSelect
export type NewStudentClub = typeof studentClubs.$inferInsert
