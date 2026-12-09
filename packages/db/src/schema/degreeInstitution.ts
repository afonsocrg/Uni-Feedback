import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  pgView,
  primaryKey,
  text,
  timestamp
} from 'drizzle-orm/pg-core'
import { degrees } from './degree'
import { institutions } from './institution'

/**
 * A degree's PARTNER schools: the other units its SIMGES registration names as
 * teaching it (migration 0069). The primary school is `degrees.facultyId` and is
 * never a row here. A partner with a faculty on the site (`institutions.facultyId`)
 * shows the degree under that faculty too; one with none is shown by name.
 * See the `joint-degrees` skill.
 */
export const degreesInstitutions = pgTable(
  'mtm_degrees__institutions',
  {
    degreeId: integer('degree_id')
      .notNull()
      .references(() => degrees.id, { onDelete: 'cascade' }),
    institutionId: integer('institution_id')
      .notNull()
      .references(() => institutions.id, { onDelete: 'cascade' }),
    // `simges`: from the registration; `manual`: added by hand
    source: text('source')
      .$type<'simges' | 'manual'>()
      .notNull()
      .default('simges'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (t) => [
    primaryKey({
      name: 'mtm_degrees__institutions_pk',
      columns: [t.degreeId, t.institutionId]
    }),
    index('mtm_degrees__institutions_institution_id_idx').on(t.institutionId),
    check(
      'mtm_degrees__institutions_source_check',
      sql`${t.source} IN ('simges', 'manual')`
    )
  ]
)

export type DegreeInstitution = typeof degreesInstitutions.$inferSelect

/**
 * Every (faculty, degree) pair where the faculty teaches the degree: the
 * primary (`is_primary`) and each partner on the site, once (migration 0069).
 * Join through it to list or count a faculty's degrees.
 */
export const facultyDegreesView = pgView('faculty_degrees', {
  facultyId: integer('faculty_id').notNull(),
  degreeId: integer('degree_id').notNull(),
  isPrimary: boolean('is_primary').notNull()
}).existing()
