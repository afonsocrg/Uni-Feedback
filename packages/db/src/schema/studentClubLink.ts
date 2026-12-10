import { sql } from 'drizzle-orm'
import {
  index,
  integer,
  pgTable,
  pgView,
  primaryKey,
  serial,
  timestamp,
  uniqueIndex
} from 'drizzle-orm/pg-core'
import { degrees } from './degree'
import { faculties } from './faculty'
import { simgesUnits } from './simgesUnit'
import { studentClubs } from './studentClub'

/**
 * The schools a student club belongs to (migration 0071). A school is a
 * `simges_units` row, so clubs at schools not on the site are linked too, and
 * appear under the faculty once `simges_units.facultyId` is set. A
 * university-wide union has one row per school. See the `student-clubs` skill.
 */
export const studentClubsSimgesUnits = pgTable(
  'mtm_student_clubs__simges_units',
  {
    id: serial('id').primaryKey(),
    studentClubId: integer('student_club_id')
      .notNull()
      .references(() => studentClubs.id, { onDelete: 'cascade' }),
    simgesUnitId: integer('simges_unit_id')
      .notNull()
      .references(() => simgesUnits.id, { onDelete: 'cascade' }),
    // Which of our faculties, when the unit stands for several (ISCTE's
    // `ies/112`); NULL: the unit's own `facultyId`. Read the two through
    // `clubLinkFacultyId`
    facultyId: integer('faculty_id').references(() => faculties.id, {
      onDelete: 'cascade'
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (t) => [
    uniqueIndex('mtm_student_clubs__simges_units_unique_idx').on(
      t.studentClubId,
      t.simgesUnitId,
      sql`coalesce(${t.facultyId}, 0)`
    ),
    index('mtm_student_clubs__simges_units_simges_unit_id_idx').on(
      t.simgesUnitId
    ),
    index('mtm_student_clubs__simges_units_faculty_id_idx').on(t.facultyId)
  ]
)

export type StudentClubSimgesUnit = typeof studentClubsSimgesUnits.$inferSelect

/**
 * The faculty a club link stands for: its own `faculty_id` (a unit standing
 * for several of ours), else its unit's. Same rule as the view below.
 */
export const clubLinkFacultyId = sql<
  number | null
>`coalesce(${studentClubsSimgesUnits.facultyId}, ${simgesUnits.facultyId})`

/** The degrees a degree club represents (degrees on the site only). */
export const studentClubsDegrees = pgTable(
  'mtm_student_clubs__degrees',
  {
    studentClubId: integer('student_club_id')
      .notNull()
      .references(() => studentClubs.id, { onDelete: 'cascade' }),
    degreeId: integer('degree_id')
      .notNull()
      .references(() => degrees.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (t) => [
    primaryKey({
      name: 'mtm_student_clubs__degrees_pk',
      columns: [t.studentClubId, t.degreeId]
    }),
    index('mtm_student_clubs__degrees_degree_id_idx').on(t.degreeId)
  ]
)

export type StudentClubDegree = typeof studentClubsDegrees.$inferSelect

/**
 * Every (faculty, club) pair, once (migration 0071). "Clubs of faculty X"
 * joins through it.
 */
export const facultyStudentClubsView = pgView('faculty_student_clubs', {
  facultyId: integer('faculty_id').notNull(),
  studentClubId: integer('student_club_id').notNull()
}).existing()
