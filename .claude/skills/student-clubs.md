---
name: Student Clubs
description: How student unions and clubs (student_clubs) are linked to schools and degrees. mtm_student_clubs__simges_units, mtm_student_clubs__degrees, the faculty_student_clubs view, clubLinkFacultyId, is_partner vs is_active, type (union / degree_club / club). Use when querying "clubs of faculty X" or "the núcleo of degree Y", adding clubs, onboarding a faculty that already has clubs, or showing clubs on the site.
user-invocable: false
---

# Student Clubs

`student_clubs` is a directory of every student union and club we know of (outreach contacts),
not only the partners shown on the site (migrations 0069, 0071, 0072).

## Columns that decide visibility

- `is_partner`: shown on the landing carousel and `/apoiantes`. Needs the club's yes.
- `is_active`: the club still exists. A dead club is kept with `false`, never deleted.
- `type`: `union`, `degree_club` (a núcleo for one degree or a small family) or `club` (interest
  clubs: investment, debate, ELSA, ...).
- `notes`: private contact caveats. **Never return it from a public endpoint.**

## Schools and degrees (many to many, migration 0071)

- **Schools: `mtm_student_clubs__simges_units`.** A school is a `simges_units` row (the national
  registry, see the `joint-degrees` skill), so a club at a school we don't cover is linked like
  any other. When the faculty is onboarded and its unit gets `simges_units.faculty_id`, its clubs
  show up under it with no backfill.
- **A unit standing for several of our faculties** (ISCTE's `ies/112`: IBS, ESPP, ECSH, ISTA) has
  no `faculty_id`; the link row's `faculty_id` says which school. A link's faculty is always
  `coalesce(m.faculty_id, u.faculty_id)` (`clubLinkFacultyId` in Drizzle).
- **A university-wide union** (AEISCTE, AAIPS) has one link per school it covers.
- **Degrees: `mtm_student_clubs__degrees`**, for degree clubs, degrees on the site only. A degree
  club is still linked to its school.

## Reading it

| Need | Use |
|---|---|
| Clubs of faculty X | join `faculty_student_clubs` (`facultyStudentClubsView`) on `faculty_id` |
| The núcleo(s) of degree Y | `mtm_student_clubs__degrees` (`studentClubsDegrees`) |
| A club's schools, including off-site ones by name | `studentClubs` relation `schools` → `simgesUnit` |

Never filter clubs by a faculty column on `student_clubs`: there is none since 0072.
