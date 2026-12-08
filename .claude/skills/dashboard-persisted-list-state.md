---
name: Dashboard Persisted List State
description: Rule that every filter, sort, search box and page-size control on an admin dashboard list page must survive navigation (persisted in localStorage). Use when adding or changing a filter, sort option, search input or page size on any dashboard page, or when adding a new dashboard list page.
user-invocable: false
---

# Dashboard Persisted List State

**Rule: any control that changes which rows a dashboard list shows, or in
what order, must be persisted.** An admin opens a row, goes back, and expects
the list exactly as they left it. Leaving one new filter on plain `useState`
silently breaks that, so a filter or sort is not done until it persists.

What counts:

| Persist | Do not persist |
| --- | --- |
| Filters (selects, toggles, date pickers, combobox picks) | Current page number (always land on page 1) |
| Sort column and direction | Open/closed state of dialogs, popovers, menus |
| Search terms | Form drafts inside dialogs |
| Page size | One-off actions (e.g. the Chats "20 random chats" shuffle) |

## How

All keys live in `STORAGE_KEYS` (`apps/dashboard/src/utils/constants.ts`),
named `uni-feedback-dashboard-<page>-<thing>`. Never inline a key string.

| State | Use |
| --- | --- |
| Any single filter, page size | `usePersistentState(STORAGE_KEYS.X, initial)`, a drop-in for `useState` |
| Search box | `useDebouncedSearch(STORAGE_KEYS.X)` |
| Table sort | `useTableSort({ storageKey: STORAGE_KEYS.X })` (see the dashboard-table-sorting skill) |
| A group of filters with shared reset or cascade logic | A dedicated hook over one JSON key, like `useAdminFilters` (faculty → degree → course) or `useFeedbackFilters` |

`useTableSort` and `useDebouncedSearch` **require** a storage key, so the
compiler makes every new call site decide. Pass `null` only when there is a
real reason the state should reset on each visit, and leave a comment saying
why. `usePersistentState` also takes `null` for that case.

Values must be JSON-serializable. Store dates as ISO strings and derive the
`Date` on read (see `GiveawayPage.tsx`, `createdAfter`).

When a filter changes, still reset `page` to 1 in the same handler.

## Shared filters

`useAdminFilters` (faculty, degree, course) is one key shared by Courses,
Degrees and Feedback on purpose: picking a faculty on one page carries over
to the others. Reuse it rather than adding a per-page faculty filter.

## Changing a persisted shape

Old values stay in admins' browsers. When you add a field to a JSON-object
key, read it with a fallback (`filters.authorFilter ?? null` in
`useFeedbackFilters`). When you change a value's meaning or type, rename the
key instead of reinterpreting stale data.

## Checklist for a new filter or sort

1. Key added to `STORAGE_KEYS`.
2. State created through one of the hooks above, not `useState`.
3. "Clear filters" / reset handlers reset it too.
4. Changing it resets `page` to 1.
