---
name: Dashboard Table Sorting
description: How sortable table columns work in the admin dashboard (useTableSort hook + SortableTableHead header). Use when adding sorting to any dashboard table, client-side or server-side, or when adding sort params to an admin list endpoint.
user-invocable: false
---

# Dashboard Table Sorting

Every sortable column in the admin dashboard behaves the same way:

- **One click** sorts the column (counts, costs and dates go biggest or
  newest first; names go A to Z).
- **A second click** flips the direction.
- **A third click** turns sorting off and the table returns to its natural
  order.
- Only one column is sorted at a time. Clicking another column starts that
  column's cycle from the top.
- The active column shows a solid arrow for its direction. Inactive sortable
  columns show a faint two-way arrow, so a reader can tell what is sortable
  and what is currently sorted.

Two pieces implement this, both in `apps/dashboard`:

| Piece | Where | Role |
| --- | --- | --- |
| `useTableSort` | `src/hooks/useTableSort.ts` | Owns the tri-state `{ key, direction } \| null` and the toggle cycle. Also ships `sortRows` for client-side tables. |
| `SortableTableHead` | `src/components/SortableTableHead.tsx` | Drop-in replacement for `TableHead` that renders the label, the arrow and `aria-sort`. |

Do not hand-roll `useState` plus an icon in a page. If the pattern needs
something new (multi-column sort, a default direction per column), extend the
hook and the header so every table gets it.

## Client-side table (small, unpaginated lists)

Used on the Users list. The hook sorts the rows you already have.

```tsx
const { directionOf, toggle, sortRows } = useTableSort<
  'feedbackCount' | 'chatCount'
>({ storageKey: STORAGE_KEYS.USERS_SORT })

const rows = sortRows(filteredUsers, (user, key) => user[key])

<SortableTableHead
  sortKey="feedbackCount"
  direction={directionOf('feedbackCount')}
  onToggle={toggle}
  align="right"
>
  Feedback
</SortableTableHead>
```

`sortRows` returns the input array untouched when no sort is active, compares
strings case-insensitively with numeric awareness, accepts numbers and dates,
and sinks `null`/`undefined` to the bottom in both directions.

Text columns should start ascending: `toggle(key, 'asc')`, or pass
`firstDirection: 'asc'` in the hook options when most columns are text.

## Server-side table (paginated lists)

For lists the API paginates (feedback, courses, chats) the client cannot sort
what it has not loaded. The hook still owns the UI state; the page forwards it
to the query and the API does the ordering. The Feedback list is the reference
implementation (`FeedbackPage.tsx` and `GET /admin/feedback`):

```tsx
const { sort, directionOf, toggle } = useTableSort<'created_at' | 'rating'>({
  storageKey: STORAGE_KEYS.FEEDBACK_SORT
})

const query = {
  page,
  limit,
  ...(sort && { sort_by: sort.key, sort_dir: sort.direction })
}
```

Reset `page` to 1 whenever the sort changes, the same as for a filter.

On the API, list endpoints take `sort_by` (a `z.enum` of the sortable
columns, never a free string) and `sort_dir` (`'asc' | 'desc'`), and fall
back to their current default order when `sort_by` is absent. The enum is the
allow-list; map each value to a column explicitly rather than interpolating
the name into SQL. Expose a `sort_by`/`sort_dir` pair in the matching
api-client query type so the page can pass the hook state straight through.

Two details of the ordering matter for pagination:

- Append the list's default order (usually `created_at DESC`) as a tiebreaker,
  otherwise rows with equal values can shuffle between pages.
- Nullable columns should use `NULLS LAST` in both directions, so rows with no
  value sink to the bottom instead of floating to the top on `DESC`.

## Persistence

Sorts must survive navigation, so `storageKey` is a required option. Pass a
key from `STORAGE_KEYS` (`src/utils/constants.ts`):

```tsx
useTableSort<SortKey>({ storageKey: STORAGE_KEYS.USERS_SORT })
```

The tri-state semantics survive: a persisted `null` sort means natural order.
Passing `storageKey: null` opts out and needs a comment saying why. The full
rule, which also covers filters, search and page size, is in the
dashboard-persisted-list-state skill.

## Sticky header

A long list should keep its header (and so its sort arrows) in view. The
Degrees list is the reference: the rows scroll inside the table's own
wrapper, under a sticky header.

```tsx
<Table containerClassName="max-h-[70vh]">
  <TableHeader className="sticky top-0 z-10 [&_th]:bg-card [&_th]:shadow-[inset_0_-1px_0_var(--color-border)] [&_tr]:border-b-0">
```

- `containerClassName` styles the `overflow-auto` wrapper `Table` renders.
  That wrapper is the scroll container, so a sticky header only sticks when
  the wrapper itself scrolls: it needs a max height.
- The cells need a background, or rows show through.
- The bottom border is an inset shadow: tables collapse borders, and a
  collapsed border scrolls away with the rows.
