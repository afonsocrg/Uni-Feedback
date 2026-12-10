---
name: Course/Degree Modelling
description: The university → faculty → degree → course hierarchy, why courses are denormalized so each course belongs to exactly one degree (duplicates linked via course_relationships), how a course that is no longer taught is marked (courses.last_taught_year, discontinued, retired), and how faculty/degree slugs are renamed without breaking URLs (slug redirects, 301). Use when importing a new faculty or degree, refreshing a curricular plan, writing course queries or listings, adding a university, when renaming a faculty or degree slug, when deleting or merging a course (course_redirects, 301), or when tempted to share a course between degrees or delete a dropped one, or when a degree is taught by several faculties (joint degrees).
user-invocable: false
---

# Course/Degree Modelling

## The hierarchy

```
universities → faculties → degrees → courses → feedback
```

**The faculty is the unit that owns data; the university only groups faculties.**
Degrees, academic terms and email suffixes all hang off `faculties`, and none of
them should ever be moved up a level: a NOVA SBE student has nothing to do with
NOVA Medical School's courses, and the two have different terms and different
email domains.

**Term names are the faculty's, labels are ours.** When adding a faculty's
`academic_terms`, name its semesters `S1` / `S2` and its whole-year term `Anual`,
and set `standard_term` (`semester_1`, `semester_2`, `annual`). The site never
shows a tagged term's `name`: it renders its own label in the reader's language
(`useTermLabel`, "1º Semestre" / "1st Semester", short "S1"). Leave
`standard_term` null for terms particular to a faculty (IST's P1-P4, a
trimester, a half-semester) and for Fall/Spring, which is what Nova SBE and Nova
IMS students say; those show their `name` as is.

**A degree has one primary faculty**, `degrees.faculty_id`, which owns its data (terms,
slug, canonical URL). A degree taught with other schools (a joint degree, "curso em
associação") lists them as partners in `mtm_degrees__partner_units`, and is shown under every
partner that is on the site. Student-facing "degrees of faculty X" reads go through
`degreeTaughtAt` / `facultyDegrees`, never `degrees.faculty_id` alone. See the
`joint-degrees` skill.

`faculties.university_id` exists purely so a growing faculty list stays
navigable (it drives the university filter chips on `/procurar`). It is
**nullable**, and every read must tolerate null: a faculty added before we know
where to file it still works everywhere, it just answers to no university chip.

When adding a faculty, set `university_id` if one of the existing universities
fits; add a `universities` row only for an institution we don't have yet.
`universities.slug` is unique and is what the browse filter selects on, so it
must not change once shipped.

## The rule

**A course belongs to exactly one degree.** `courses.degree_id` is a single,
non-null foreign key, and that is deliberate.

When the same real-world curricular unit is taught in several degrees, it is
**duplicated**: one `courses` row per degree. The duplicates are then linked to each
other through `course_relationships` with `relationship_type = 'identical'`.

This is a denormalization, chosen on purpose. Do **not** "fix" it by adding a
degree join table, by making `degree_id` nullable, or by pointing several degrees at
one course row.

## Why

Course attributes are genuinely per-degree, not per-course. The same unit routinely
plays a different role depending on the degree it appears in.

Real example from FLUL, where two degrees share five units:

| Curricular unit | In Tradução | In Estudos Comparatistas |
|-----------------|-------------|--------------------------|
| História e Teoria da Tradução | **mandatory** | conditioned option |
| O Estudo da Literatura | conditioned option | **mandatory** |
| Comunicação Intercultural | conditioned option | **mandatory** |
| Tradução para os Media | conditioned option | free option |

`is_mandatory` is the clearest case, but `ects`, `duration` and the curricular year a
unit sits in all vary the same way. With one row per (course, degree) these are just
columns on `courses`, and no extra join is needed to read them.

## Consequences

- **Duplicate names are expected, not a bug.** In production: 6299 courses under 3403
  distinct names. Roughly half of all course rows share a name with another row.
- **Never deduplicate courses by name.** A query that collapses on `name` will merge
  units from unrelated degrees.
- **Feedback stays attached to the (course, degree) a student actually took.** This is
  the main practical payoff: a student reviewing "Comunicação Intercultural" reviews
  it as taught in *their* degree, and the reviews never pool across degrees unless we
  choose to pool them at read time.

## Linking identical courses

`course_relationships` is a symmetric edge table:

```
source_course_id, target_course_id, relationship_type ('identical' by default), created_at
```

- Primary key is `(source_course_id, target_course_id, relationship_type)`.
- **Rows are stored in both directions.** All 16 494 production rows have their
  mirror, so a lookup only needs to match on `source_course_id`. When inserting a
  link, insert both directions.
- Indexed on `(source, relationship_type)` and `(target, relationship_type)`.
- `relationship_type` is free text with a default of `'identical'`, so other kinds of
  relationship can be added later without a migration.

## When importing a new faculty or degree

1. Create one `courses` row per (unit, degree). Duplicating a unit across degrees is
   correct.
2. Set `is_mandatory` and `ects` from **that degree's** study plan, not from the
   unit's identity.
3. Linking duplicates via `course_relationships` is a **separate, later step**. It is
   not required for a degree page to work, so do not block an import on it.

## Courses no longer taught (`courses.last_taught_year`)

When a faculty drops a course from its plan, **keep the row and set
`last_taught_year`**. Never delete it: it carries reviews, its page is indexed, and the
students who took it are the best reviewers it will ever have. Added 2026-10-20
(migration 0045), first used by the IST 2026/2027 refresh.

- **Meaning.** `NULL` = still taught. A value is the last school year it ran, in the
  `feedback.school_year` encoding (`2025` = 2025/2026). Helpers in `@uni-feedback/utils`:
  `isDiscontinued(lastTaughtYear)` and `getLatestReviewableSchoolYear(lastTaughtYear)`.
- **Not the same as "no offerings".** A course with no `course_offerings` is still taught
  with an unknown semester (FLUL language options, Nova IMS degrees with no calendar).
  It goes in the degree page's trailing "Other" bucket. Never infer "discontinued" from
  missing offerings; read the column.
- **A discontinued course has no offerings and no group memberships.** Retiring one
  deletes both in the same transaction as setting the column. Check 605 flags a mismatch.
- **What the column changes:**

| Surface | Behaviour |
|---|---|
| Degree page | Not in the year/term sections, the filters or "Other". Listed in a collapsed "Cadeiras que já não são lecionadas" section at the end, opened by a search that matches one. Excluded from the page's structured data |
| Course page | A notice says since when it is no longer taught. Reviews and the feedback CTA stay |
| Search (`/courses/search`, hero, feedback picker) | Still found, ranked after every course still taught, tagged "Até 25/26" (`LastTaughtTag`) |
| Feedback | Accepted for school years up to `last_taught_year` only (submit, and edits that move the year). The form offers no later year. Reviews already stored for a later year stay editable (check 508 lists them) |
| `degree_stats.course_count` | Counts only courses still taught. A degree left with none drops off its faculty page |
| AI chat | Tools return `lastTaughtSchoolYear`; the prompt forbids recommending the course. `get_degree`'s curriculum leaves it out; `search_courses` still finds it |
| Identical links | Unchanged: reviews still pool across the `identical` set |
| Dashboard | Course detail has an editable "Last taught in" field |

- **Coming back.** A course taught again gets `last_taught_year = NULL`. A refresh does
  this for every matched course.
- **Setting it.** The year is the one before the plan that dropped it: a course missing
  from the 2026/2027 plan gets `2025`. A refresh keeps an older value it finds, so a
  course retired in 2024 keeps 2024.

## Renaming a faculty or degree slug

Faculty and degree pages live at `/<faculty slug>/<degree slug>` (`degrees.slug` is unique only
within its faculty). Renaming a slug is safe: just `UPDATE` it, in SQL or anywhere else.

- **Triggers record the old slug** (migration 0046) in `faculty_slug_redirects` /
  `degree_slug_redirects`, in the same transaction. Never write those tables by hand.
- **Rows point at the entity's id**, not at the new slug, so a chain of renames (a → b → c)
  resolves to the current slug in one hop. Moving a degree to another faculty records its old
  (faculty, slug) too.
- **A live slug always wins.** The loaders of `$facultySlug.tsx` and
  `$facultySlug.$degreeSlug.tsx` only look up a redirect after the live lookup failed
  (`findFacultySlugRedirect`, `findDegreeSlugRedirect` in `@uni-feedback/db`), and the triggers
  delete a redirect as soon as a live row takes its slug.
- **The answer is a 301** to the current URL, keeping the language prefix and the query string.
  Faculty and degree redirects compose (`/old-faculty/old-degree`, one hop). Under a partner
  faculty of a joint degree the redirect keeps the partner in the URL.
- **Redirects never expire.** Sitemap and canonical tags read the live slugs, so they are current
  without doing anything.
- **What a rename still costs:** saved degree filters (`filterStorage`, keyed by slug) reset once
  for that degree, and PostHog's `degreeSlug` property splits at the rename date. The remembered
  last degree heals itself: its path goes through the redirect and the page saves the new slug.
- Deploy order for a rename on prod: migration 0046 must exist before the app ships (the loaders
  query the tables), then rename.

## Deleting a course that has a successor

Course pages are addressed by id (`/cadeiras/<id>`, `/en/courses/<id>`, and `/feedback` under
each), so a rename never breaks them, but a delete does. Deleting is rare (a dropped course is
retired with `last_taught_year`, above); it happens when two rows of one course are merged, or
when a whole degree goes and some of its courses live on, identical, in another degree.

- **Write the redirect in the same script as the DELETE:**
  `INSERT INTO course_redirects (old_course_id, course_id) VALUES (<deleted>, <survivor>)`
  (migration 0063). There is no trigger, because a DELETE does not say where the course went.
  For a dropped degree, the survivor is the course it was linked to in `course_relationships`;
  read those edges **before** deleting them.
- **The website answers with a 301** to the same page of the survivor, keeping language, sub-page
  and query string (`redirectIfCourseMoved`, called by both course loaders after the live lookup
  failed). No successor means a plain 404.
- **Deleting a course that is itself a redirect target cascades its redirects away.** Repoint
  them to the new survivor first (`UPDATE course_redirects SET course_id = ...`).
- Deploy order: migration 0063 before the app ships (the loaders query the table).
