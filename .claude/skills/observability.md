---
name: Observability & Product Analytics
description: How website-ssr instruments product analytics with PostHog — the `analytics` abstraction in app/utils/analytics.ts, event naming, the funnels we track (feedback submission, referral/share, give-another), the PostHog dashboard that visualizes them, and the rule that EVERY website-ssr feature ships with observability. Use when adding or changing user-facing behavior on the website, adding tracking, defining events, reasoning about funnels/flows, or updating dashboards.
user-invocable: false
---

# Observability & Product Analytics

Every user-facing feature on `website-ssr` ships **with observability**. Building
a flow and instrumenting it are one task, not two. If you add a button, a form
step, a CTA, or a funnel branch and it has no event, the feature is not done.

## The one rule

**Never call `posthog.capture` / `posthog.*` directly from a component.** All
tracking goes through the typed `analytics` object in
`apps/website-ssr/app/utils/analytics.ts`. This keeps events discoverable,
consistently named, and typed at the call site.

```ts
import { analytics } from '~/utils/analytics'

analytics.feedback.submitted({ courseId, hasComment: true })
```

`trackEvent()` (the low-level primitive `analytics` is built on) already guards
SSR (`typeof window`) and queues calls made before PostHog loads, replaying them
from `posthog.init`'s `loaded` callback. Don't re-implement those guards; call
`analytics.*`. The queue matters for mount events: `posthog.init` runs in a
`root.tsx` effect, which React runs after every child's effects, so until
2026-11-19 a page's mount event on a full page load was silently dropped
(`course_page_viewed` only counted client-side navigations). Counts of mount
events before that date are undercounts, not comparable with later ones.

## How the abstraction is organized

`analytics` is a nested object grouped by **feature area**, each key a
strongly-typed function that wraps a single event:

```
analytics
├── feedback     — the review submission lifecycle (form → submit → success)
├── referral     — invite/share actions (WhatsApp / copy / native share)
├── auth         — email/OTP login flow
├── engagement   — upvotes, reports
├── discovery    — course search / cards / filters
└── navigation   — cross-page CTA clicks that lead into a flow
```

Supporting types live alongside it: `FeedbackEntryPoint`, `ReferralSurface`,
`ShareChannel`. Use them instead of bare strings so the set of valid values
stays closed and greppable.

## Adding an event

1. Pick the right feature-area namespace (add one if the feature is genuinely
   new).
2. Add a typed method. Props are an object; each prop is typed. Give it a
   docstring saying what user action it represents.
3. Event name: `snake_case`, `feature_action` shape, past-tense for completed
   actions (`feedback_submitted`, `referral_link_copied`), and stable — renaming
   an event breaks historical funnels in PostHog.
4. Call it from the component at the moment the action happens.

```ts
// in analytics.ts
referral: {
  shareClicked: (props: {
    channel: ShareChannel
    surface: ReferralSurface
    giveawayActive: boolean
  }) => trackEvent('referral_share_clicked', props),
}
```

## Property conventions

- **Always include enough dimensions to slice the funnel**: which surface, which
  entry point, auth state, whether a campaign (e.g. giveaway) was active.
- **Shared components take a `surface`/`source` prop** so one component used in
  several places still produces distinguishable events. Example:
  `<ReferralShareButtons surface="profile" />` vs `surface="feedback_success"`.
  Never emit an event from a reusable component without a caller-supplied origin.
- **Intent vs completion are separate events** when the action can fail
  silently. `referral_share_clicked` (intent) is distinct from
  `referral_link_copied` (the clipboard write actually resolved).
- Don't put PII in properties. IDs (courseId, feedbackId) are fine; raw comment
  text, emails, etc. are not.

## The landing page

Instrumented on 2026-10-18 (`analytics.landing`). Before that the only evidence was
PostHog's `$pageleave` scroll percentage and autocapture, which showed the median
landing visit seeing about one screen, and the hero search used by roughly eight
times as many people as the course picker. Those queries were fragile (autocapture
classes change); these events are the stable version.

- **Per-section reach:** `landing_section_viewed{section, position,
  isAuthenticated}`, once per section per page view, when the section's top passes
  the bottom quarter of the viewport. Every section is wrapped in
  `TrackedSection` in `routes/landing.tsx`, which is also where the page order
  lives. `hero` fires on load and is the denominator; the curve of the others,
  broken down by `$device_type`, is "how far do they scroll". `position` is the
  place in the order at the time, so after a reorder compare by `section`, and
  use `position` to see the effect of the move. A section that rendered nothing
  (zero height, e.g. the chat switch off) does not fire.
- **Hero search:** `landing_search_focused` (once per page view) →
  `course_search_performed{surface: 'landing_hero'}` (1s debounce, separate from
  the 200ms fetch debounce, so half-typed words do not count) →
  `landing_search_result_clicked{resultType: course | degree | faculty |
  browse_all | enter, position, resultsCount, queryLength}`. `position` is the
  row within its group; null for `browse_all` / `enter`.
- **Course picker ("Que curso estás a tirar?"):**
  `landing_picker_faculty_selected{facultySlug, position, layout: mobile_chips |
  desktop_list}` → `landing_picker_degree_clicked{facultySlug, degreeSlug,
  position, changedFaculty}` or `landing_picker_see_all_clicked{facultySlug}`.
  `changedFaculty: false` means they took a degree of the preselected (most
  active) faculty. Its reach is `landing_section_viewed{section: 'browse'}`.
- **Live feed:** `landing_feed_scrolled{method: arrow | swipe}` (first sideways
  scroll per page view; autocapture only ever saw the desktop arrows, used by 4
  people in 30 days) and `landing_feed_card_clicked{feedbackId, courseId,
  position}`. A click at a high `position` also implies a scroll.

Search vs picker, the question these were added for: hero search users =
`landing_search_focused`; picker users = `landing_picker_faculty_selected` or
`landing_picker_degree_clicked`; normalise each by its section's
`landing_section_viewed` to separate "not used" from "not reached".

## The 404 page

`NotFound` (rendered by the root `ErrorBoundary` for 404/400) reuses the hero
search box with `surface="not_found"`, so its searches never count towards the
landing funnel.

- **Entry:** `not_found_viewed{path}`. Broken down by `path`, it is the list of
  dead links people actually follow (old slugs, typos, links from outside).
- **Search:** `not_found_search_focused` → `course_search_performed{surface:
  'not_found'}` → `not_found_search_result_clicked` (same props as
  `landing_search_result_clicked`).
- **Shortcuts:** `not_found_link_clicked{target: browse | chat | home | back}`.
  `chat` only shows when chat entry points are on; `back` only when there is
  history to go back to.

## Links to perks

Every link to `/vantagens` from another page fires `perk_entry_point_clicked{source}`
(`footer`, `points_page`, `profile`, `feedback_success`, `giveaway`) and sits behind
`SHOW_PERKS_ENTRY_POINTS`. After a review that unlocks something, `perk_unlock_shown{count}`
is the denominator of the `feedback_success` clicks. The giveaway page's partner tiles are
`perk_card_clicked{from: 'giveaway'}`; the other perks at the bottom of a promotion page are `from: 'related'`.
A click on the partner's site or profiles on its promotion page is `perk_partner_link_clicked{target}`.
Opening one of the partner's photos large there fires `perk_photo_opened{position, photoCount}`.

## The partner's validation page

`/vantagens/validar#<secret>` is used by perk partners' staff, and its URL holds a
secret. There `root.tsx` skips Clarity and starts PostHog with
`VALIDATION_POSTHOG_CONFIG` (`app/utils/partnerValidation.ts`): only our own events, URLs
cut at the `#`, nothing stored, no pageviews, autocapture or automatic exception capture.
Never put the secret or a student's code in an event, an error's context or a log. Events:
`perk_validation_opened` -> `perk_validation_checked{result, method}` ->
`perk_validation_confirmed{method}`, plus `perk_validation_failed`,
`perk_scanner_started` and `perk_scanner_failed{reason}`.

## Funnels we care about (product monitoring)

Think in **funnels and flows**, not isolated clicks. When you touch a flow,
make sure every step between entry and conversion emits an event so the drop-off
is visible. The current funnels:

**Feedback submission**
`feedback_form_link_clicked` (entry CTA) → `feedback_form_viewed` →
in-form field steps → `feedback_form_submit_clicked` → `feedback_submitted` /
`feedback_submission_failed` / `duplicate_feedback_shown` →
`feedback_success_viewed`.

**Who the email whitelist turns away.** A course accepts the email domains of every
school that teaches its degree (skill `joint-degrees`). Rejections land in two events:
`auth_unsupported_domain_entered{emailDomain, courseId}` (`trigger` =
`feedback_submission`: signed out, in the sign-in popup) and
`feedback_submission_failed{courseId, emailDomain}` with `errorMessage` "Email must end
with ..." (signed in, refused by the API). A domain of a school we cover, rejected on a
course, may be a joint degree missing a partner row: the workspace's
`sql/checks/feedback_rejected_domains.sql` sorts them.

The in-form steps, in order, on the course-specific form
(`CourseSpecificFeedbackForm`): `feedback_form_school_year_selected` →
`feedback_form_ratings_entered` (fires once, when both the star rating and the
workload are set) → `feedback_form_comment_entered` (fires once, when the
comment first holds real text). These two are the visibility into the gap
between viewing the form and clicking submit; a student who drops between school
year and ratings shows as no `..._ratings_entered`. Each fires at most once per
form instance (guarded by a ref), so they read as funnel milestones, not
interaction counts. Note the older `..._faculty_selected` / `..._degree_selected`
/ `..._course_selected` events belong to a removed multi-step form and no longer
fire; the course now comes from the URL, so the equivalent signals are
`course_selected_from_browser` (browser) and `feedback_course_changed` (change
course dialog).

**Sign-in wall (shared `AuthDialog`)**
`auth_dialog_shown` → `auth_email_entered` → `auth_otp_requested` →
`auth_otp_entered` → `auth_completed`, with two named exits:
`auth_dialog_closed{stage}` (`input`: left before or after typing, `error`:
left after a failure; the code step cannot be closed) and `auth_failed`. Every
step carries `trigger`: `feedback_submission`, `correction`, `helpful_vote`,
`report`, `chat`. Callers of `AuthenticatedButton` pass it in `authModalProps`.

Before 2026-10-18 `AuthenticatedButton` did not forward `trigger`, so upvote,
report and correction sign-ins were all recorded as `feedback_submission`, and
the steps after `auth_dialog_shown` often carried no `trigger` at all. For older
data, split by `$pathname` (`/cadeiras/N/feedback` or `/en/courses/N/feedback`
is the form) instead of trusting `trigger`. In the 90 days to that date, 177
people saw the dialog on the form and 126 entered an email. On course pages it
was 54 and 5, which had made the form's wall look twice as leaky as it was.

**Referral / share** (growth lever — invites beat raw volume)
`feedback_success_viewed` (or profile / giveaway surface) →
`referral_share_clicked` (channel × surface) → `referral_link_copied` →
_(invited friend signs up — conversion, tracked server-side / via ref param)_.

**Course correction / contribution** (data quality)
`correction_contribute_prompt_viewed` (denominator, see below) →
`correction_dialog_opened` (entry) → `correction_submitted` /
`correction_submission_failed` / `correction_dialog_dismissed` (abandonment,
carries how far the user got). Note the auth wall sits between opening and
submitting: `AuthenticatedButton` swallows the submit click for logged-out users
and raises `auth_dialog_shown` instead, so that drop-off shows up there rather
than as a correction event.

Every event carries `entryPoint` (`CorrectionEntryPoint`), because the dialog has
two surfaces: `course_info_card` is the generic "suggest a correction" action in
the course header (no field pre-chosen), and `content_section` is the
description / assessment / bibliography section, which pre-fills its own field and
hides the field picker. `hasExistingContent` splits the two intents that share
the dialog: `false` is a gap we asked a student to fill, `true` is an edit of
what we already show, and it is the number to watch when asking whether
crowd-maintained course data actually works.

`correction_contribute_prompt_viewed` fires once per page view when a content
section scrolls into view. It is the only real denominator for the section CTAs,
since everything after it requires a click. Until 2026-10-25 the sections were
tabs and it fired when a student opened one, so counts before and after that
date are not comparable.

**Course page** (`/cadeiras/:id`, since 2026-10-25 one page of sections with a
table of contents, like the degree page, instead of tabs)
`course_page_viewed{courseId, feedbackCount, sections}` (entry) →
`course_section_viewed{courseId, section: feedback | sobre | avaliacao |
bibliografia}`, once per section per view, so reach per section = its views over
page views. Navigation: `course_toc_clicked{section, surface: sidebar |
mobile_sheet}`, `course_toc_opened` (mobile sheet).
Feedback preview (since 2026-11-19): only the first 7 cards show, with a
"Ver todo o feedback" button. `course_feedback_more_viewed{courseId, shownCount,
totalCount}` (the button scrolled into view, once per view; the denominator, as
only courses with more feedback show it) → `course_feedback_expanded{same}`.
Compare `course_section_viewed{sobre}` reach by `feedbackCount` before and after
to see whether the preview gave the other sections their readers back.

**Give-another feedback** (post-submission re-engagement)
`feedback_success_viewed` → one of:
`feedback_form_link_clicked{source: success_recommendation}` (tap a suggested
course), `{source: success_browse_all}`, or `{source: success_modal}` (give
another) → back into the submission funnel.

**Faculty picker** (`/procurar`, the top of browse)
`browse_page_viewed` (entry, denominator; carries `facultyCount` /
`universityCount`, plus `restoredUniversitySlug` when the page came up already
filtered from a previous visit) → `browse_faculty_search_performed` and/or
`browse_university_filter_applied` (`universitySlug` is null on clear, which is
the signal the filter hid what the student wanted) → `browse_faculty_selected`
(conversion; `positionInList` next to `hasSearchQuery` / `hasUniversityFilter`
says whether narrowing actually shortened the path) → `faculty_page_viewed`,
which continues into the course-discovery funnel below.

The search and the chips were added because the faculty list passed 13 entries.
If they stay unused while `facultyCount` climbs, the list length isn't the
friction, and the filtering UI should go rather than grow.

The university chip persists across visits (localStorage), which is why the
restore is a property of the *view* event rather than its own applied event.
Read `restoredUniversitySlug` against
`browse_university_filter_applied{universitySlug: null}`: a restored filter that
students routinely clear on arrival is one we should not have persisted.

**Course discovery** (browse, consumer-side)
Since 2026-10-22 the course listing lives on each degree's course browser
(`/:faculty/:degree/cadeiras`, EN `.../courses`), not on the degree page (which is now
"learn about the degree" with a per-year plan summary). Entry there:
`degree_courses_page_viewed{facultySlug, degreeSlug, courseCount, pastCourseCount}`. Arrivals
from the degree page: `degree_courses_cta_clicked{surface: plan_section}` (`header` until
2026-10-25, when the header's button was removed); a year
chip in the degree page's plan summary is `degree_plan_year_selected{curriculumYear}`.

**Curricular plan** (since 2026-11-15). A degree with a plan (migration 0064) draws it in the
"plano" section instead of the summary; `degree_page_viewed{hasPlan}` says which one rendered,
so the two can be compared. Years start collapsed: `degree_plan_year_toggled{yearFrom, yearTo,
expanded}`, and `expanded: true` over `degree_page_viewed{hasPlan}` is how many come to the degree
page for the plan (picking a plan version opens the years that differ, without this event). In the plan: `degree_plan_pool_opened{itemId, year, label, optionCount}` (a pool open to several years shows in each; `year` is the one it was opened under), `degree_plan_option_group_toggled{surface: pool|track, group, expanded}` (a list past 20 entries folds its groups)
(a choice opened), `degree_plan_version_selected{versionId, version}` (Nova SBE A/B, FDUL
turmas), `degree_plan_track_opened{trackId, kind, track}`,
`degree_plan_description_toggled{surface: plan | version, versionId, expanded}` (the plan's
description and the picked version's text start clamped to 3 lines on phones, 4 from `sm` up, when
longer; since 2026-11-26), and
`degree_plan_course_clicked{courseId, surface: block | pool_option | track}` (the plan's way
into a course page). Corrections: `error_report_clicked{surface: degree_plan}`, the "Sugerir
correção" link under every plan; over `degree_page_viewed{hasPlan}` it says whether the
community-fix loop gets used. Since 2026-11-26 the version pick and the open (degree page) or
folded (course list) years are remembered per plan, across pages and languages
(`utils/planStorage.ts`): `degree_plan_state_restored{surface: degree_page | course_list,
versionId, pickedAxisCount, yearCount}` fires when a page opens on them, and so years opened by a
restore send no `degree_plan_year_toggled`. A restore followed by `degree_plan_version_selected`
in the same view says the remembered pick was in the way.
Before that date the funnel's entry was `degree_page_viewed` and searches carried
`surface: 'degree_page'`; from then on they carry `degree_courses_page`.
`degree_courses_page_viewed` (entry, denominator) → `course_search_performed`
(`surface`: `degree_courses_page` browse search vs `feedback_course_browser` /
`change_course_dialog` review search; carries `resultsCount`, so a query that
returns nothing is a visible dead end) and/or
`course_filter_applied` → `course_card_clicked` (a course opened from the
listing, `sourcePage` + flat `positionInList`). This is the top of any
consumer-to-contributor funnel: `course_card_clicked` (or `course_detail`
pageview) → `feedback_form_link_clicked` → the submission funnel above.

Courses no longer taught (`courses.last_taught_year`) sit in a collapsed section at the
end of the degree's course browser (`/cadeiras`; the degree page until 2026-10-22). `degree_page_viewed` carries `pastCourseCount` next to
`courseCount` (which counts only courses still taught), and
`degree_past_courses_toggled{expanded, pastCourseCount}` fires when the student opens
or closes it by hand (a search that matches one opens it without firing). Opens per
view with `pastCourseCount > 0` is how often students come looking for a course that
left the plan. Clicks inside it are ordinary `course_card_clicked`.

Since 2026-11-19 the course browser lists every year in turn under a sticky search bar,
and the year chips are tabs that jump to a year instead of filtering (so
`course_filter_applied{filterType: curriculum_year}` stops firing).
`degree_courses_year_jumped{curriculumYear}` fires on a tab click; on phones the filters
fold behind one button, and `degree_courses_filters_opened{activeFilterCount}` fires when
its sheet opens.

**Plan-shaped course browser** (since 2026-11-19). A degree with a curricular plan lists
its plan on `/cadeiras` instead of the offerings: years, a column per semester, choices as
pools (open, scrolling inside), with each course's rating. `degree_courses_page_viewed{hasPlan}`
says which listing rendered. Clicks carry `course_card_clicked{planSection: course |
pool_option | not_in_plan, filtered}` (a fixed course, a pool's option, or "Outras cadeiras";
`filtered` when a search or filter narrowed the list), so browsing and searching can be told
apart without pairing clicks with searches by session. Pools fold (closed next to fixed courses, open when a slot holds only
choices, open while filtering but still foldable): `degree_courses_pool_toggled{itemId, label,
optionCount, expanded, filtered}` when a student opens or closes one by hand (`filtered` since
2026-11-24: folded during a search or filter, where a new search reopens every matching pool). Years fold too, remembered per degree
(a 3rd-year student folds the 1st and 2nd): `degree_courses_year_toggled{curriculumYear,
expanded}`; a year tab or a `?year=` link to a folded year opens it (the tab still fires
`degree_courses_year_jumped`). A pool's (or the plan's) (?) opening
fires `degree_courses_plan_info_opened{itemId, label}` (`itemId` null for the plan's "Como
funciona"). The plan's own filters: `course_filter_applied{filterType: plan_track}` for a
track (specialization, Major); the type chip there means fixed course vs pool. Version chips
reuse `degree_plan_version_selected`. Since 2026-11-26 the picker there is partial: each row
(Ramo, Minor, or the one unnamed row) opens with "Todos", and a pick matching several versions
lists them as one flat list (rows carry `course_card_clicked{planSection: merged}`). The event
then carries `axis` (null for the unnamed row), `value` (`all` for Todos), `matchingCount`, and
`versionId`/`version` null unless exactly one version matches. A sort picked on `/cadeiras` (since 2026-11-19, either layout):
`course_filter_applied{filterType: sort, filterValue: rating | workload |
alphabetical}` (rating is the default; "most feedback" was dropped on 2026-11-19 with the
count on the rows). Before that, sort picks only show in `$autocapture` clicks on the option
buttons (`elements_chain LIKE 'button%'`, matching the option label); a click on the closed
chip carries the current sort's label too, so filter those out. Before this, 2/3 of the sessions that clicked a course
on `/cadeiras` never searched (Oct 22 to Nov 19, 2026): browsing is the main use.

**Faculty hub and type pages** (since 2026-10-22, `analytics.faculty`). The hub (`/ist`)
keeps `faculty_page_viewed` as its entry; a type page (`/ist/licenciaturas`, `/ist/mestrados`,
...) fires `faculty_type_page_viewed{facultySlug, type, degreeCount, sections}`. Both pages:
`faculty_section_viewed{page, section}` once per section per view (`page` is `hub` or the
degree type), `faculty_toc_clicked{page, section, surface}`, `faculty_toc_opened{page}`, and
`faculty_link_clicked{page, target, surface}` for every link out (`target`: degree,
degree_admission, type_page, faculty, university, course, campus_map, campus_website). The
hub's type chips over the degree table: `faculty_degree_type_selected{type}` (`type: all` for the
"Todos" chip, the default since 2026-11-24). Its search (name or acronym, client-side):
`faculty_degree_search_performed{searchQuery, resultsCount, type}` once the query settles (since
2026-11-24). From 2026-10-24 to 2026-11-24 the hub capped each type's table at 8, with a "Ver mais N"
link, `faculty_link_clicked{target: type_page, surface: courses_table_more}`; it now lists every
degree in a scrolling box. Errors:
`error_report_clicked{surface: 'faculty_type_page'}`.
The propinas page (`/ist/propinas`, since 2026-11-03) reuses the same events with
`page: 'fees'` (so its view is `faculty_type_page_viewed{type: 'fees'}`): the hub and type
pages link to it with `faculty_link_clicked{target: fees_page, surface: related}`, its
source links are `target: fee_source, surface: about`, and its degree links carry
`surface: fees_<type>`, as does the "Como te candidatas" link under each type's table
(`target: admissions_page`, to that type's section on the candidaturas page, since 2026-11-12).
Its FAQ chat footer is `chat_faq_footer_clicked{surface: 'faculty_fees_page'}`.
The candidaturas page (`/nova-sbe/candidaturas`, EN `/admissions`, since 2026-11-12) does the
same with `page: 'admissions'` (view: `faculty_type_page_viewed{type: 'admissions'}`). Its way
out per route is `faculty_apply_link_clicked{section, route, audience, kind: apply | info,
roundStatus}` (same shape as `degree_apply_link_clicked`, per faculty). Each section links to
the type pages of the degrees it applies to ("Ver os mestrados a que se aplica", `target:
type_page, surface: admissions_<section>`); the degrees with rules of their own are listed with
two links each, the name to the degree page (`target: degree`) and a muted "ingresso" to its
Ingresso (`target: degree_admission`), `surface: admissions_own`. Each section's tuition line
("Ver propinas de cada curso") is `target: fees_page, surface: admissions_<section>`; FAQ footer `chat_faq_footer_clicked{surface: 'faculty_admissions_page'}`.
Entries into it: `faculty_link_clicked{target: admissions_page, surface: banner |
admissions_section | related}` (the hub's "Candidaturas abertas" banner, the hub's Candidaturas
section, Relacionados on the hub, type and propinas pages), and from a degree's Ingresso
`degree_apply_link_clicked{kind: faculty_page}`. `faculty_page_viewed` carries
`applicationsOpen` (the banner showed) since then, so the banner's rate is its clicks over
hub views with `applicationsOpen: true`.

**Joint degrees** (since 2026-12-08, skill `joint-degrees`). A joint degree renders under its
primary faculty's URL and under every partner on the site. `degree_page_viewed` carries
`isJointDegree` (more than one school teaches it) and `isPartnerView` (the URL's faculty is a
partner; its canonical is the primary's). The "Curso em associação com" note fires
`joint_degree_school_clicked{facultySlug, degreeSlug, targetFacultySlug, isPrimary, isExternal}`
(`targetFacultySlug` null and `isExternal: true` for a school not on the site). Its rate is clicks
over `degree_page_viewed{isJointDegree: true}`; `isPartnerView` splits how many arrive through a
partner. In listings, the joint-degree badge's popover fires
`joint_degree_badge_opened{pageSlug, degreeSlug, surface}` (`faculty_hub`, `faculty_type_page`,
`university_degrees`, `university_bachelors`, `course_page` (a joint degree's course header, since
2026-12-10, `pageSlug` the course's primary faculty); `pageSlug` the faculty's or university's): whether
students wonder what the mark means (since 2026-12-10).

**Degree page v2 sections** (since 2026-10-21). `degree_page_viewed` carries `sections`
(the section ids that rendered: `sobre`, `plano`, `ingresso`, `depois`, `destaques`,
`campus`, `faq`, `relacionados`). `degree_section_viewed{section}` fires once per section
per view as it scrolls into sight, so reach per section = its views over page views whose
`sections` contain it. Navigation: `degree_toc_clicked{section, surface: sidebar |
mobile_sheet}` (`header_button` until 2026-10-22, when the header button started linking to
`/cadeiras` as `degree_courses_cta_clicked`), `degree_toc_opened` (mobile sheet). Content:
`degree_about_toggled{expanded}`, `degree_admission_table_opened`,
`degree_source_link_clicked{source: dges | infocursos | fees | admissions | campus_map |
campus_website}`, `degree_related_clicked`. Gaps: `missing_info_clicked{field, fields}` ("Sabes
isto? Ajuda-nos a completar"; the campus section lists all its gaps under one prompt, so
`fields` has them all and `field` is the first); `error_report_clicked` gained surfaces `degree_admission`
and `degree_outcomes` (`degree_courses_page`, at the foot of `/cadeiras`, until 2026-11-19: the page now has only the "Falta alguma cadeira?" form link). Chat: `chat_degree_prompt_clicked{template, section,
isAuthenticated}` → `chat_opened{source: 'degree_page_prompt'}` (the chat sends the
question itself, after the login wall when signed out). Every FAQ (degree page, `/ingresso`,
`/saidas-profissionais`, faculty hub and type pages, university page) ends with "Tens outra
pergunta? Pergunta ao nosso chat": `chat_faq_footer_clicked{surface, degreeId, destination:
chat | contact, isAuthenticated}` → `chat_opened{source: 'faq'}` (scoped to the degree on
degree pages; `contact` when the chat entry points are off). The plan summary's search box
(back 2026-10-23) fires `search_performed{surface: 'degree_page'}`.

**Degree sub-pages** (since 2026-10-22, prds/content_rich_pages.md decision 22):
`/:faculty/:degree/ingresso` (EN `/admission`) and `/saidas-profissionais` (EN `/careers`).
Entry: `degree_subpage_viewed{facultySlug, degreeSlug, page: admission | careers, hasData}`
(`hasData: false` = only "we don't have this yet" prompts; those pages are also `noindex`).
On `/ingresso` it also carries `hasApplyInfo` (the "Como te candidatas" section shows a guide or
round dates) and `applicationsOpen` (some route has a round open today). The way out to the
official site is `degree_apply_link_clicked{route: cna | direct | special, audience, kind: apply
| info | faculty_page, roundStatus: open | upcoming | closed | none}` (since 2026-10-30; `kind: apply` is the
portal link, shown only while a round is open, `info` the admissions page otherwise; since
2026-11-12 a route shared with other degrees shows only its status there and `faculty_page` is
its "Ver calendário e requisitos" link to the faculty's candidaturas page); its rate is over
`degree_subpage_viewed{page: admission, hasApplyInfo: true}`. The section's source links are
`degree_source_link_clicked{source: admissions}`; the section's "Alguma data, requisito ou
valor desatualizado? Avisa-nos" is `error_report_clicked{surface: degree_admission_apply}`. The year-by-year
tables on `/ingresso` show 5 years until "Mostrar todos os anos": `degree_table_expanded{table: grades |
fees}` (expanding clicks only).
Arrivals: `degree_subpage_link_clicked{page, surface}`, where `surface: section` is the "Ver
tudo sobre o ingresso / as saídas" link under the degree page's summary section (the only
surface since the degree tabs, `surface: subnav`, were removed on 2026-10-23; older events
may still carry it). The plan summary's links into `/cadeiras` are
`degree_courses_cta_clicked{surface: plan_optional | plan_more, curriculumYear}`: "N
optativas no X.º ano" (opens the browser on that year, electives only) and "Ver mais N
cadeiras" under each term the summary cut down to its most reviewed courses
(before 2026-10-24, one "Ver as outras N cadeiras" link under the whole year). Source links reuse `degree_source_link_clicked`, prompts reuse
`missing_info_clicked` (new fields `requirements`, `application_dates`, `careers`, and
`entry_grade` since 2026-10-30: the Ingresso summary's grade card when there is no grade,
"Entraste? Partilha a tua nota" on mestrados, the demand signal for prds/entry_grades.md), and the
foot of each page reports `error_report_clicked{surface: degree_admission_page |
degree_careers_page}`.

**O meu percurso: declaring a degree** (`analytics.journey`)
Two entry surfaces, split by `surface` (`profile` / `chat`):
`journey_viewed{degreeCount, hasInferred, fromDot}` (profile tab) or
`journey_chat_prompt_shown{state}` (chat empty state, `inferred` / `empty`) →
`journey_degree_form_opened{mode}` → `journey_degree_saved` /
`journey_degree_save_failed{status}` / `journey_degree_form_cancelled{step}`.
The one-time guess has a one-click path: `journey_inferred_confirmed` or
`journey_inferred_dismissed`; editing it lands as
`journey_degree_saved{fromInferred: true, changedInferredDegree}`, and
`changedInferredDegree` true means the guess was wrong. `fromDot` on
`journey_viewed` is the only measure of whether the account-menu red dot
brings anyone in. `journey_chat_prompt_dismissed` is "Agora não", which only
hides the prompt for that chat: it is shown again on every new empty chat until
a degree is saved, so `journey_chat_prompt_shown` counts chat opens, not people.

**AI Chat: discovery → signup → first answer** (the acquisition funnel)

The chat is login-gated, so its funnel is a signup funnel, and the question it
has to answer is whether the chat *acquires* students or merely makes existing
ones log in. Every step carries `source` (which entry point they arrived from:
`navbar`, `course_page`, `course_page_inline`, `landing_inline`, `degree_page`, `degree_page_prompt`,
`degree_page_list_end` (the muted link under a degree's course list, since 2026-11-24, which
replaced the button inside its search field: 1 message from ~1,260 visitors in five weeks),
`faculty_page`, `browse_page`, `footer`, `mobile_menu`, `landing`, `direct`), so
discovery is segmentable end to end.

**Official profiles** (since 2026-10-24): the icon row in the university and faculty hub
headers (`components/common/OfficialLinks.tsx`, reviewed rows of `entity_links`) reports
`university_link_clicked` / `faculty_link_clicked` with `surface: header` and `target` the
kind: `linkedin | instagram | tiktok | x | facebook | youtube`. The website keeps its own
target (`official_site`): a button on the university page, the row's first icon (a globe) on
the faculty hub. A campus whose URL repeats the faculty's shows no website link on the map.

**University page campus map** (since 2026-12-11): each pin's popup links to its faculty
("Ver página da faculdade"), reported as `university_link_clicked{target: faculty, surface:
campuses_section_popup}` (the faculty cards above stay `surface: faculty_cards`). The campus
list under the map is folded there ("Ver as moradas dos 13 campi"):
`campus_list_toggled{page: university, universitySlug, open}`. The faculty cards sit in a
box of fixed height that scrolls; its first scroll per page view:
`university_faculties_scrolled{universitySlug, page, facultyCount}`.

**Campus directions** (since 2026-12-11): every campus popup (university, faculty and degree
pages) has a quiet "Como chegar" link to Google Maps directions, which replaced "Abrir no
Google Maps" (a map search). It fires `campus_directions_clicked{page, universitySlug?,
facultySlug, degreeSlug?, campus}`, one event to answer "does anyone use it?", on top of
each page's own link event (`target`/`source: campus_map`).

**Where a chat arrival came from** (since 2026-10-24): `chat_opened` carries
`referrerPath` (the previous in-app pathname, e.g. `/ist/leic-a/ingresso`) and
`referrerPage` (its `getPageName` bucket), next to `source` (the entry point).
`source: faq` alone can't say which FAQ; break down by `referrerPage`. Both are
null for an external arrival (PostHog's `$referrer` has that). Recorded by the
root on every pathname change (`utils/navigationHistory.ts`), because
`document.referrer` is frozen after client-side navigations.

**The course page asks in place** (since 2026-09-23). Its entry is a text box,
not a button: `chat_inline_prompt_submitted{source: 'course_page', courseId,
isAuthenticated, messageLength}` fires on the course page, then the chat page
opens with `source: 'course_page_inline'` and sends the question itself, so the
funnel continues at `chat_message_sent` with no typing on the chat page.

Signed out, the login wall opens **on the course page**, before the chat does:
`chat_inline_prompt_submitted{isAuthenticated: false}` →
`chat_login_wall_shown{source: 'course_page_inline'}` → the `auth_*` steps →
`chat_login_wall_completed` → `chat_opened{isAuthenticated: true}`. So these
signups never appear as a signed-out `chat_opened`, and the dashboard's "Chat
signup funnel" (which starts there) does not count them. Read them from
`chat_login_wall_shown` broken down by `source`, or start a funnel at
`chat_inline_prompt_submitted` with `isAuthenticated` = false. The
question travels in router state, never the URL, so it never reaches
`$current_url`. Compare `course_page_inline` against the old `course_page` button
opens to judge whether asking in place converts better.

**The landing page has the same box** (since 2026-10-18, `AskChatSection`, right
under the hero), added for mobile, where the chat otherwise hides in the drawer.
Same component (`AskChatInput`), unscoped:
`landing_section_viewed{section: 'ask_chat'}` →
`chat_inline_prompt_submitted{source: 'landing', courseId: null}` →
`chat_opened{source: 'landing_inline', hasContext: false}`. Signed out, the
wall opens on the landing page with `source: 'landing_inline'`. Break the
section's funnel down by device type: mobile is the reason it exists.

`chat_opened{source, hasContext, isAuthenticated, chatCount}` →
`chat_message_sent{isFirstMessage}` → `chat_login_wall_shown{source, hasContext}`
→ `auth_email_entered{trigger: 'chat'}` → `auth_otp_requested` →
`auth_otp_entered` → `auth_completed{trigger: 'chat', isNewUser}` →
`chat_login_wall_completed{source}` → `chat_answer_received`.

**`chat_opened` fires for signed-out visitors too**, and must keep doing so. It
once lived inside the `listChats()` promise, which is a 401 when there is no
session, so the first step of a signup funnel was missing exactly the people the
funnel measures. Anything that gates this event on a successful authenticated
request reintroduces that. `isAuthenticated` is what splits the two funnels (see
the AI Chat dashboard below); `chatCount` is null when signed out, because a
401 is not an empty list.

Read `auth_completed{trigger: 'chat'}` broken down by `isNewUser`: that split is
the whole claim. A high conversion rate made entirely of returning students means
the chat is a retention feature, not an acquisition one, whatever the funnel
looks like.

Drop-off has three named exits rather than a silent gap, because each needs a
different fix: `chat_login_wall_abandoned{source}` (closed the dialog),
`auth_unsupported_domain_entered{emailDomain, trigger}` (typed an address from a
university we do not cover, which is demand we cannot serve and names the
institution to look at next; sent when they leave the field or press send, once
per domain, never from a render effect, which logs every keystroke prefix), and `auth_failed{step, errorType, trigger}`.

**AI Chat: the coverage signal** (what we could not answer)

Replaces the per-faculty gate that was removed before launch: instead of guessing
in advance which universities we can serve, we let everyone ask and measure what
comes up short.

`chat_gap_shown{chatId, kind, courseId}` (`kind`: `no_reviews`, `missing_field`,
`no_courses`) → `chat_gap_action_clicked{kind, action}` (`share`, `review`,
`correct`, `add_course`) → `correction_dialog_opened{entryPoint: 'chat_answer'}`
→ `correction_submitted`. That last pair is decision-rule B from the chat PRD:
contributions attributable to a chat entry point.

For people who cannot sign up at all:
`chat_access_request_opened{source}` → `chat_access_request_submitted{source,
facultyCount, hasQuestion}`. Someone who already sent one gets the receipt
instead of the form and fires `chat_access_request_already_sent{source}`, so
subtract it from `opened` before reading the conversion rate: otherwise people
coming back to check on a request they already made look like fresh demand that
refused to convert.

When you add a new flow, document its funnel here (steps + event names) so the
next person can build the PostHog funnel without reverse-engineering the code.

## The PostHog dashboard (keep in sync with this file)

These funnels are visualized on the **[Feedback & Growth Funnels](https://eu.posthog.com/project/63103/dashboard/795858)**
dashboard (PostHog project `63103`, dashboard id `795858`, pinned). The dashboard
and this skill are two views of the same taxonomy — **when you add, rename, or
remove an event or funnel, update BOTH**: edit this file *and* the dashboard
(via the PostHog MCP). A renamed event silently breaks the matching insight.

Current tiles:

| Insight | Type | Steps / series |
| --- | --- | --- |
| Feedback submission funnel | funnel | `feedback_form_viewed` → `feedback_form_submit_clicked` → `feedback_submitted` |
| Submission outcomes over time | trends | `feedback_submitted` / `feedback_submission_failed` / `duplicate_feedback_shown` |
| Give-another funnel (post-submission) | funnel | `feedback_success_viewed` → `feedback_form_link_clicked` (source contains `success`) → `feedback_submitted` |
| Referral share rate (success screen) | funnel | `feedback_success_viewed` → `referral_share_clicked` (surface = `feedback_success`) |
| Referral shares by channel | trends | `referral_share_clicked` broken down by `channel` |
| Referral shares by surface | trends | `referral_share_clicked` broken down by `surface` |
| Copy link: clicked → copied | funnel | `referral_share_clicked` (channel = `copy`) → `referral_link_copied` |
| Course contribution funnel (content sections) | funnel | `correction_contribute_prompt_viewed` → `correction_dialog_opened` → `correction_submitted` (both filtered to `entryPoint` = `content_section`) |
| Course data submitted: gaps filled vs edits | trends | `correction_submitted` broken down by `hasExistingContent` |

## The AI Chat dashboard

The chat has its own board: **[AI Chat](https://eu.posthog.com/project/63103/dashboard/947370)**
(dashboard id `947370`, pinned). Same sync rule as above.

| Insight | Type | Steps / series |
| --- | --- | --- |
| Chat signup funnel (signed-out arrivals) | funnel | `chat_opened` (`isAuthenticated` = false) → `chat_message_sent` → `chat_login_wall_shown` → `auth_email_entered` → `auth_completed` (auth steps filtered to `trigger` = chat) → `chat_answer_received` |
| Chat usage funnel (already signed in) | funnel | `chat_opened` (`isAuthenticated` = true) → `chat_message_sent` → `chat_answer_received` |
| Acquisition vs re-login (the whole claim) | trends | `auth_completed` (`trigger` = `chat`) broken down by `isNewUser` |
| Discovery: which entry point brings them | trends | `chat_opened` broken down by `source` |
| Login wall: the three named exits | trends | `chat_login_wall_shown` / `_completed` / `_abandoned`, plus `auth_unsupported_domain_entered` and `auth_failed` (`trigger` = chat) |
| Universities we turn away | trends | `auth_unsupported_domain_entered` broken down by `emailDomain`, 90d |
| Turn health: sent, answered, failed, abandoned | trends | `chat_message_sent` / `chat_answer_received` / `chat_error_shown` / `chat_answer_abandoned` |
| Answer quality: thumbs | trends | `chat_message_rated` broken down by `rating`, with `chat_message_rating_cleared` |
| Coverage gaps: what we could not answer | trends | `chat_gap_shown` broken down by `kind` |
| Gap to contribution (decision rule B) | funnel | `chat_gap_shown` → `chat_gap_action_clicked` → `correction_submitted` (`entryPoint` = `chat_answer`) |
| Access requests (people who cannot sign up at all) | funnel | `chat_access_request_opened` (minus `chat_access_request_already_sent`) → `chat_access_request_submitted`, 90d |
| Ceilings hit: quota and resting | trends | `chat_quota_reached` / `chat_resting_shown` |
| Does the answer send them back into the site? | trends | `chat_answer_received` vs `chat_citation_clicked` |

**Why two funnels and not one.** The login wall is only ever shown to a
signed-out student. Put both populations in one ordered funnel and every
already-signed-in student is counted as dropping off at `chat_login_wall_shown`,
a step they were never shown: a healthy chat with loyal users would read as
catastrophic wall conversion, and the wall would look like the problem. So the
split happens at step one, on `chat_opened.isAuthenticated`, and that property
exists for exactly this reason. The signed-out funnel is the acquisition claim;
the signed-in one is the ceiling it is trying to reach.

All tiles use `filterTestAccounts: true` and a 30-day default window. Insights
reference events by name, so a saved insight can exist before its event has been
ingested (fine — it populates once the feature ships). To create/edit tiles, use
the PostHog MCP (`dashboard-create`, `insight-create`), following its
schema-first workflow (`info` → `schema` → `call`).

## Errors (PostHog error tracking)

Frontend errors land in PostHog error tracking as `$exception` events:

- **Uncaught errors and unhandled rejections:** `capture_exceptions: true` in the
  `posthog.init` call in `root.tsx`. Nothing to do per feature. `before_send`
  (`~/utils/exceptionNoise.ts`) drops the ones with no frame in our `/assets/` bundles
  (extensions, in-app browsers); add new known noise there.
- **Render and loader errors:** React Router catches these, so they never reach
  `window.onerror`. The root `ErrorBoundary` reports them with `captureError`
  (`source: 'error_boundary'`). 4xx route responses (404s) are skipped on purpose.
- **Errors you catch and handle** (a failed request you show a toast for) are invisible
  unless you report them: call `captureError(error, { ... })` from
  `~/utils/analytics`, never `posthog.captureException` directly (the one rule).

Server-side errors (SSR loaders, the API) are not in PostHog; they are only in the
container logs. Never log a full email address there: wrap it in `maskEmail`
(`apps/api/src/utils/maskEmail.ts`). Like every other event, nothing is captured in dev.

## Checklist when shipping a website-ssr feature

- [ ] Every meaningful user action in the new flow emits an `analytics.*` event.
- [ ] Entry, key steps, success, and failure/abandonment are all covered (a
      funnel with only a success event can't show drop-off).
- [ ] Events carry dimensions to segment by (surface/source, auth state, active
      campaign).
- [ ] Reusable components receive their origin via prop, not a hardcoded string.
- [ ] Event names are `snake_case`, stable, and this file's funnel section is
      updated if a new flow was added.
- [ ] If a new flow/funnel was added or an event renamed, the PostHog dashboard
      (`795858`) and the table above are both updated to match.
- [ ] No direct `posthog.*` calls; no PII in properties.
