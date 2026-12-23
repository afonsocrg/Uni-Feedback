---
name: Joint Degrees
description: How a degree taught by several schools (a joint degree, "curso em associação", "em associação com") is modelled and shown. The simges_units registry (SIMGES teaching units), simges_units.faculty_id, mtm_degrees__partner_units partner rows, degreeTaughtAt / degreeAliasTaughtAt / facultyDegrees / getDegreeSchools / findDegreeTaughtAt, partner-context degree pages with a canonical to the primary, and counting distinct degrees in totals. Use when writing any "degrees of faculty X" or "courses of faculty X" query, adding a faculty whose degrees might already exist under another faculty, merging two degree rows that are one registration, or touching the degree page's joint note.
user-invocable: false
---

# Joint Degrees

Migration 0070. A plain overview for people: `packages/db/README.md`, "Joint degrees". Spec and the
longer explainer live in the private workspace (`prds/joint_degrees.md`, `docs/data-model/joint_degrees.md`).

## The model

- **Identity is the SIMGES registration.** One degree row per registration
  (`sources.degree_external_ids`, source `simges`; unique per id). The DGES course code is
  never used for identity.
- **One primary faculty**: `degrees.faculty_id`. It owns the slug, terms, canonical URL and
  everything loaders already read from it. It is never duplicated in the partner table.
- **Partners**: `mtm_degrees__partner_units (degree_id, simges_unit_id, faculty_id, source)`. `source` is
  `simges` (backfilled from the course page's teaching units; the loader replaces these) or
  `manual` (kept). `faculty_id` is set only for a unit that stands for several of our faculties
  (ISCTE's `ies/112`: one SIMGES unit, four of our schools): it says which school teaches this
  degree. A partner's faculty is always `coalesce(m.faculty_id, u.faculty_id)`
  (`partnerFacultyId` in Drizzle); every read and the `faculty_degrees` view use that rule.
- **`simges_units`** (SIMGES's organic units; `university_name` holds the
  institution, the IES): every SIMGES teaching unit (`simges_key` `uo/N`, or `ies/N` for a school
  with no units), with name, university name, website and its SIMGES page. Not a faculty:
  most are not on the site, and we never add stub `faculties` rows for them.
- **`simges_units.faculty_id`** links a unit to the faculty it is (many units to one faculty:
  IST is `uo/234` and `uo/235`). A partner with a faculty (its row's or its unit's) is "on the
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
  `/faculties/:id/degree-options` (degree pickers), course search by faculty and chat's faculty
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
- **The `faculty_degrees` view** reads `degrees`, `mtm_degrees__partner_units` and
  `simges_units`: a migration that changes the type of, or drops, a column it uses must drop and
  recreate the view.
- **A partner's own degree with the same slug wins** at `/<partner>/<slug>`, and the note's link
  for that partner then opens the other degree. Check 614 flags it. A joint degree's current slug
  also wins over a partner's own OLD slug (a redirect): `/<partner>/<old>` shows the joint degree
  instead of redirecting. Rare; rename one if it happens.
- **A joint degree's row shows its own figures under every school** (Afonso, 2026-12-10, reversing
  2026-12-08: without them a partner's rows read as missing data). The type page's table (grade,
  vagas, employability, fee) and the propinas page and the Candidaturas fee table list it with its
  data. **Faculty-wide figures keep to the faculty's own degrees** (`isPrimary`): the hub's entry
  summary, the type page's total vagas and its "nota mais alta" FAQ, and the university cards' grade
  range. A partner's places are applied for through the primary, so adding them would misstate the
  faculty's intake. A faculty gets no Candidaturas page from joint degrees alone, and the degree's
  own Ingresso page, under any faculty, links its shared routes to the primary's Candidaturas page.
- **Listings mark a joint degree** (`JointDegreeBadge`, next to the acronym): a handshake, the logos
  of the other schools on the site that have one (at most 3), then "+X" counting every other school
  (past the third, on the site without a logo, or not on the site: never initials or names there;
  Afonso, 2026-12-10); tapped or clicked, a popover says
  "Curso em associação com ..." naming every other school, those we don't cover included. On the
  faculty hub and type pages and the university's degree and licenciatura lists (and a joint
  degree's course header), not the propinas page. Data: `lib/jointSchools.server.ts` (`loadJointSchools`, the row's own faculty left out).
- **University lists** show a joint degree once, linked to its primary, with its figures (one row
  for the degree, not a partner surface); the faculty filter matches every faculty that teaches it
  (`facultySlugs`), so filtering by a partner shows that same row, figures included.
- **A degree with no primary (`faculty_id` NULL) has no partners anywhere**: the view,
  `degreeTaughtAt` and `getDegreeSchools` all drop its partner rows (nothing to anchor them to).
- **The generator never deletes `simges_units` rows** (upsert by `simges_key`) and only deletes
  `source = 'simges'` partner rows, so `manual` rows survive a registry refresh; the cascade from
  `simges_units` only fires on a hand-run delete. `url`/`source_url` must be http(s) (a CHECK):
  `gen_sql.py` adds a missing scheme and drops anything else.
- **Campuses:** a faculty hub tile shows only that faculty's campuses for a joint degree (the tile
  is about the faculty); the degree page itself, under any faculty, lists every campus.
- **Any school that teaches a degree may review its courses** (Afonso, 2026-12-10). The login
  email is the proof of school, so a course of a joint degree accepts the email domains of the
  primary and of every partner on the site (an FFUL student reviews FMUL's LCN). Read them with
  `getDegreeReviewerDomains(degreeId)`: `POST /courses/:id/feedback` checks it and the feedback
  page passes it to the sign-in modal (`degree.allowedEmailSuffixes`). A primary with no domains
  stays open to any email; a partner with none adds nothing. Tests:
  `apps/api/src/routes/__tests__/jointDegreeReviewers.test.ts`.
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
- **The course page** (`/cadeiras/:id`) has no school in its URL, so it renders under the degree's
  primary (header, logo, breadcrumbs), wherever the student came from. A joint degree's course
  says so in the eyebrow, after the degree's name (the mark is about the degree): "Licenciatura em
  Ciências da Nutrição · FMUL 🤝 [logos] +1", with the listings' `JointDegreeBadge`
  (`surface: 'course_page'`), not under the heading (Afonso, 2026-12-10). The eyebrow is the
  degree's full name (the breadcrumb has its acronym) and the primary's short name, on one line:
  a long degree name truncates, never the school or the mark. Its popover holds the same `JointDegreeNote`, with links, led by the
  degree's name ("Mestrado em Ciência Cognitiva, em associação com FLUL, FMUL e FPUL",
  `degree_page.joint.course_lead`), every school except the primary. Its loader returns
  `degreeSchools` (`getDegreeSchools`) and `jointSchools` (`toJointSchool`, primary left out). Carrying the
  partner's context into the course page, or `courses.taught_by_faculty_id`, are possible later.
- Analytics: `joint_degree_school_clicked`, `degree_page_viewed{isJointDegree, isPartnerView}`
  (skill `observability`).

## Data work

- Backfill and refresh: the workspace's `scrapers/loaders/institutions/gen_sql.py`, from the
  SIMGES sweep (`simges_sweep.py institutions`, then the course sweep). It writes the registry,
  `simges_units.faculty_id`, the `simges` registrations and the partner rows. On duplicate
  registrations it still writes everything except the duplicates, lists them under "Merges needed"
  in `report.md` and exits 2: merge first, then rerun. It is not a full refresh: it never clears
  an `simges_units.faculty_id` that `units.json` stopped mapping, and leaves the `simges` partner
  rows of a registration that dropped out of the sweep (fix those by hand). Units that stand for
  several of our faculties (`--group-faculties`, ISCTE) get no `faculty_id` (except a page marked with
  `"faculty"` in `units.json`: Sintra's `uo/380`), so their partner rows need the school set by hand
  (`faculty_id` on the row), else they show as off-site schools. An ISCTE degree taught by two ISCTE
  schools has the second as a `manual` row on `ies/112` with its `faculty_id`.
- Checks in the workspace's `sql/checks/`: 613 (a partner faculty has its own copy of a joint
  degree: merge them), 614 (a joint degree's slug is taken at a partner, by the partner's own
  degree or another joint degree), 615 (a degree with no SIMGES registration). A registration
  on two degrees and a missing partner row are caught by the generator, not by a check: the
  database allows one degree per registration and does not store SIMGES's teaching units.
- Onboarding a faculty: before importing its degrees, check whether any is a registration
  we already have under another faculty. If so, add a partner row, do not create a second
  degree.
