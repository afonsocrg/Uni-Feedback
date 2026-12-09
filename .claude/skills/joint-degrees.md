---
name: Joint Degrees
description: How a degree taught by several schools (a joint degree, "curso em associação", "em associação com") is modelled and shown. The institutions registry (SIMGES units), institutions.faculty_id, mtm_degrees__institutions partner rows, degreeTaughtAt / degreeAliasTaughtAt / facultyDegrees / getDegreeSchools / findDegreeTaughtAt, partner-context degree pages with a canonical to the primary, and counting distinct degrees in totals. Use when writing any "degrees of faculty X" or "courses of faculty X" query, adding a faculty whose degrees might already exist under another faculty, merging two degree rows that are one registration, or touching the degree page's joint note.
user-invocable: false
---

# Joint Degrees

Migration 0069. A plain overview for people: `packages/db/README.md`, "Joint degrees". Spec and the
longer explainer live in the private workspace (`prds/joint_degrees.md`, `docs/data-model/joint_degrees.md`).

## The model

- **Identity is the SIMGES registration.** One degree row per registration
  (`sources.degree_external_ids`, source `simges`; unique per id). The DGES course code is
  never used for identity.
- **One primary faculty**: `degrees.faculty_id`. It owns the slug, terms, canonical URL and
  everything loaders already read from it. It is never duplicated in the partner table.
- **Partners**: `mtm_degrees__institutions (degree_id, institution_id, source)`. `source` is
  `simges` (backfilled from the course page's teaching units; the loader replaces these) or
  `manual` (kept).
- **`institutions`** (despite the name, SIMGES's organic units; `university_name` holds the
  institution, the IES): every SIMGES teaching unit (`simges_key` `uo/N`, or `ies/N` for a school
  with no units), with name, university name, website and its SIMGES page. Not a faculty:
  most are not on the site, and we never add stub `faculties` rows for them.
- **`institutions.faculty_id`** links a unit to the faculty it is (many units to one faculty:
  IST is `uo/234` and `uo/235`). A partner whose institution has a `faculty_id` is "on the
  site".

## Reading it

All in `@uni-feedback/db` (`packages/db/src/queries/jointDegrees.ts`):

| Need | Use |
|---|---|
| Drizzle `where`: degree taught at faculty X | `degreeTaughtAt(facultyId)` (or a column SQL as the faculty) |
| Raw SQL with `FROM degrees d` | `${degreeAliasTaughtAt(facultyId)}` |
| Group or join per faculty | the `faculty_degrees` view: `facultyDegreesView` (Drizzle), `${facultyDegrees}` (raw SQL). Prefer it to `degreeTaughtAt` as a join condition: an OR join over faculties x degrees plans badly (JIT) |
| The degree page's schools list | `getDegreeSchools(ids)`: primary, partners on the site, then off-site |
| A degree URL under a faculty | `findDegreeTaughtAt(facultyId, slug)`: the faculty's own degree wins a slug tie |

Rules:

- **Student-facing "degrees/courses of faculty X" never filter on `degrees.faculty_id`
  alone.** Faculty hubs, type/admissions/fees pages, the landing picker, faculty search,
  `/faculties/:id/degrees` (sign-up picker), course search by faculty and chat's faculty
  matching all go through the helpers above.
- **Totals count distinct.** A university or site total counts a joint degree, its courses
  and reviews once (`count(distinct ...)`), never a sum of faculty totals. Per-faculty
  numbers include the partner degrees.
- **Where a degree appears once** (global degree search, university degree lists, course
  pages, the sitemap) it is under its primary.
- **A partner row never points at the primary faculty's own units.** Only the generator
  (`gen_sql.py`) guarantees it, so reads that list (faculty, degree) pairs dedupe anyway
  (the `faculty_degrees` view leaves out the primary's own units and has one row per partner
  faculty, however many of its units are listed; the landing picker reads the view).
- **The `faculty_degrees` view** reads `degrees`, `mtm_degrees__institutions` and
  `institutions`: a migration that changes the type of, or drops, a column it uses must drop and
  recreate the view.
- **A partner's own degree with the same slug wins** at `/<partner>/<slug>`, and the note's link
  for that partner then opens the other degree. Check 614 flags it. A joint degree's current slug
  also wins over a partner's own OLD slug (a redirect): `/<partner>/<old>` shows the joint degree
  instead of redirecting. Rare; rename one if it happens.
- **Admissions, outcomes and fees belong to the primary.** A partner's pages list the joint degree
  (hub, type page) but carry none of its figures: no grade, vagas, employability or fee, in tables,
  summaries, FAQs or university cards. A partner's Candidaturas and propinas pages leave it out, and
  a faculty gets no Candidaturas page from joint degrees alone. The degree's own Ingresso page,
  under any faculty, links its shared routes to the primary's Candidaturas page.
- **University lists** show a joint degree once, linked to its primary, with its figures (one row
  for the degree, not a partner surface); the faculty filter matches every faculty that teaches it
  (`facultySlugs`), so filtering by a partner shows that same row, figures included.
- **A degree with no primary (`faculty_id` NULL) has no partners anywhere**: the view,
  `degreeTaughtAt` and `getDegreeSchools` all drop its partner rows (nothing to anchor them to).
- **The generator never deletes `institutions` rows** (upsert by `simges_key`) and only deletes
  `source = 'simges'` partner rows, so `manual` rows survive a registry refresh; the cascade from
  `institutions` only fires on a hand-run delete. `url`/`source_url` must be http(s) (a CHECK):
  `gen_sql.py` adds a missing scheme and drops anything else.
- **Campuses:** a faculty hub tile shows only that faculty's campuses for a joint degree (the tile
  is about the faculty); the degree page itself, under any faculty, lists every campus.
- **Admin lists stay by primary.** The admin degree page shows partners read only; editing
  them is SQL.

## The degree page

- `/<partner>/<degree>` renders in the partner's context (header, breadcrumbs, links). Data
  that hangs off a faculty (academic terms, the university) comes from the primary.
- `rel=canonical` and hreflang point at the primary's URL: loaders return `canonicalPath`,
  root's `HreflangLinks` reads it from the last route match. The sitemap lists only the
  primary's URL.
- The note under the header (`JointDegreeNote`): "Curso em associação com ..." / "Joint degree
  with ...", every school except the current one. On the site: a link to its faculty page
  (not its page for the degree, which shows the same courses and reviews), with the faculty's logo (when it has one) inside the link, text-high (`SchoolLogo`
  `size="xs" decorative`). Off the site: name and university, linking to its website (else its
  SIMGES page), no logo. Each comma sits in its school's span so a wrap never starts a line with it.
- Old slugs under a partner redirect to the partner's URL (`findDegreeSlugRedirect`).
- Analytics: `joint_degree_school_clicked`, `degree_page_viewed{isJointDegree, isPartnerView}`
  (skill `observability`).

## Data work

- Backfill and refresh: the workspace's `scrapers/loaders/institutions/gen_sql.py`, from the
  SIMGES sweep (`simges_sweep.py institutions`, then the course sweep). It writes the registry,
  `institutions.faculty_id`, the `simges` registrations and the partner rows. On duplicate
  registrations it still writes everything except the duplicates, lists them under "Merges needed"
  in `report.md` and exits 2: merge first, then rerun. It is not a full refresh: it never clears
  an `institutions.faculty_id` that `units.json` stopped mapping, and leaves the `simges` partner
  rows of a registration that dropped out of the sweep (fix those by hand). Units that stand for
  several of our faculties (`--group-faculties`, ISCTE) get no `faculty_id`, so as a partner they
  show as off-site schools.
- Checks in the workspace's `sql/checks/`: 613 (a partner faculty has its own copy of a joint
  degree: merge them), 614 (a joint degree's slug is taken at a partner, by the partner's own
  degree or another joint degree), 615 (a degree with no SIMGES registration). A registration
  on two degrees and a missing partner row are caught by the generator, not by a check: the
  database allows one degree per registration and does not store SIMGES's teaching units.
- Onboarding a faculty: before importing its degrees, check whether any is a registration
  we already have under another faculty. If so, add a partner row, do not create a second
  degree.
