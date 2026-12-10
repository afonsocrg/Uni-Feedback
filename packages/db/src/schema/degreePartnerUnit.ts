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
import { faculties } from './faculty'
import { simgesUnits } from './simgesUnit'

/**
 * A degree's PARTNER schools: the other units its SIMGES registration names as
 * teaching it (migration 0069). The primary school is `degrees.facultyId` and is
 * never a row here. A partner with a faculty on the site (`simges_units.facultyId`)
 * shows the degree under that faculty too; one with none is shown by name.
 * See the `joint-degrees` skill.
 */
export const degreesPartnerUnits = pgTable(
  'mtm_degrees__partner_units',
  {
    degreeId: integer('degree_id')
      .notNull()
      .references(() => degrees.id, { onDelete: 'cascade' }),
    simgesUnitId: integer('simges_unit_id')
      .notNull()
      .references(() => simgesUnits.id, { onDelete: 'cascade' }),
    // Which of our faculties this partner is, when the unit stands for several
    // (ISCTE's `ies/112`); NULL: the unit's own `facultyId`. Read the two
    // through `partnerFacultyId`
    facultyId: integer('faculty_id').references(() => faculties.id, {
      onDelete: 'cascade'
    }),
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
      name: 'mtm_degrees__partner_units_pk',
      columns: [t.degreeId, t.simgesUnitId]
    }),
    index('mtm_degrees__partner_units_simges_unit_id_idx').on(t.simgesUnitId),
    check(
      'mtm_degrees__partner_units_source_check',
      sql`${t.source} IN ('simges', 'manual')`
    )
  ]
)

export type DegreePartnerUnit = typeof degreesPartnerUnits.$inferSelect

/**
 * The faculty a partner row stands for: its own `faculty_id` (a unit standing
 * for several of ours), else its unit's. Same rule as the view below.
 */
export const partnerFacultyId = sql<
  number | null
>`coalesce(${degreesPartnerUnits.facultyId}, ${simgesUnits.facultyId})`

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
