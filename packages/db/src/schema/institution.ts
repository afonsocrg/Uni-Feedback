import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex
} from 'drizzle-orm/pg-core'
import { faculties } from './faculty'

/**
 * The national registry of teaching units (DGES SIMGES organic units, and the
 * institutions with no unit split), loaded from the registry, never by hand
 * (migration 0069). A school we don't cover is a row here and nothing else: no
 * faculty, slug, logo or page. `facultyId` says which of our faculties a unit is;
 * several units can be one faculty (IST is Alameda and Taguspark in the
 * registry). Used to list a joint degree's partner schools.
 */
export const institutions = pgTable(
  'institutions',
  {
    id: serial('id').primaryKey(),
    // `uo/<id>` (SIMGES detalhes_uo) or `ies/<id>` (detalhes_ies)
    simgesKey: text('simges_key').notNull(),
    name: text('name').notNull(),
    // The institution a unit belongs to ("Universidade de Lisboa")
    universityName: text('university_name'),
    // The school's website as the registry has it; may be NULL or dated
    url: text('url'),
    // The registry page: always present, the link of last resort
    sourceUrl: text('source_url').notNull(),
    // Our faculty, when the unit is one we cover; NULL for every school we don't
    facultyId: integer('faculty_id').references(() => faculties.id, {
      onDelete: 'set null'
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (t) => [
    uniqueIndex('institutions_simges_key_idx').on(t.simgesKey),
    index('institutions_faculty_id_idx').on(t.facultyId),
    check(
      'institutions_simges_key_format',
      sql`${t.simgesKey} ~ '^(uo|ies)/[0-9]+$'`
    ),
    // Both end up in a public href: http(s) only
    check(
      'institutions_url_format',
      sql`${t.url} IS NULL OR ${t.url} ~* '^https?://'`
    ),
    check('institutions_source_url_format', sql`${t.sourceUrl} ~* '^https://'`)
  ]
)

export type Institution = typeof institutions.$inferSelect
export type NewInstitution = typeof institutions.$inferInsert
