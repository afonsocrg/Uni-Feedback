---
name: localStorage Conventions
description: Reference documentation for localStorage usage patterns, naming conventions, SSR safety rules, and the storage wrapper utility. Use when working with client-side storage.
user-invocable: false
---

# localStorage Conventions

This document defines the conventions for managing localStorage in the Uni Feedback codebase.

## Key Naming Convention

**All localStorage keys MUST be prefixed with `uni-feedback-` for namespace isolation.**

- ✅ `uni-feedback-selected-faculty-id`
- ✅ `uni-feedback-last-email`
- ❌ `selectedFacultyId` (no prefix)
- ❌ `faculty_id` (no prefix)

**All keys must be defined in `STORAGE_KEYS` constant** (`~/utils/constants.ts`):

```typescript
export const STORAGE_KEYS = {
  SELECTED_FACULTY_ID: 'uni-feedback-selected-faculty-id',
  SELECTED_DEGREE_ID: 'uni-feedback-selected-degree-id',
  // ...
} as const
```

## Storage Patterns

### Individual Keys (Preferred)

Use separate localStorage keys for independent preferences that change separately.

**When to use:**
- Independent preferences (faculty, degree, last email)
- Simple values that don't need to change together
- Most use cases

**Example:**
```typescript
localStorage.setItem(STORAGE_KEYS.SELECTED_FACULTY_ID, '5')
localStorage.setItem(STORAGE_KEYS.LAST_LOGIN_EMAIL, 'user@example.com')
```

### JSON Objects (For Related Data)

Use a single key with a JSON object for contextual/related data that changes as a unit.

**When to use:**
- Page-specific filters with context (e.g., `degreeFilters` includes facultySlug + filters)
- Related data that should be validated/invalidated together
- Data with context that needs to be checked before restoration

**Example:**
```typescript
// Degree filters include context (facultySlug) + actual filters
const data = {
  facultySlug: 'ist',
  filters: {
    degreeType: 'master'
  }
}
localStorage.setItem(STORAGE_KEYS.DEGREE_FILTERS, JSON.stringify(data))
```

See `~/utils/filterStorage.ts` for an example of contextual filter storage.

## SSR Safety Rules

**CRITICAL: localStorage only exists in the browser, not on the server.**

### Safe Contexts

Only access localStorage in these contexts:
1. **Inside `clientLoader`** (with `clientLoader.hydrate = true` if needed on page load)
2. **Inside `useEffect` hooks**
3. **Inside event handlers** (onClick, onChange, etc.)
4. **Behind the storage wrapper** (`~/utils/storage.ts`)

### Unsafe Contexts

❌ **NEVER access localStorage:**
- At module level (outside functions)
- In server loaders
- In component render (outside useEffect)
- During SSR

### Example

```typescript
// ❌ WRONG - Runs during SSR
const savedValue = localStorage.getItem(STORAGE_KEYS.SELECTED_FACULTY_ID)

// ✅ CORRECT - Client-only with guard
export async function clientLoader() {
  const savedValue = localStorage.getItem(STORAGE_KEYS.SELECTED_FACULTY_ID)
  // ...
}

// ✅ CORRECT - In useEffect
useEffect(() => {
  const savedValue = localStorage.getItem(STORAGE_KEYS.SELECTED_FACULTY_ID)
  // ...
}, [])
```

## Storage Wrapper Utility

**Prefer using the storage wrapper (`~/utils/storage.ts`) over direct localStorage access.**

The wrapper provides:
- SSR safety built-in
- Type conversions (number ↔ string)
- Consistent error handling
- Centralized business logic (e.g., clearing degree when faculty changes)

### Usage

```typescript
import { storage } from '~/utils/storage'

// Get values (SSR-safe, returns undefined on server)
const facultyId = storage.getSelectedFacultyId() // number | undefined
const degreeId = storage.getSelectedDegreeId()   // number | undefined

// Set values (no-op on server)
storage.setSelectedFacultyId(5)
storage.setSelectedDegreeId(10)
```

### Direct localStorage Access

Only use direct localStorage when:
- The storage wrapper doesn't have a method for your use case yet
- You're working with complex filter objects (use helper functions like `filterStorage.ts`)

When using direct access, always:
1. Check `typeof window !== 'undefined'` for SSR safety
2. Use keys from `STORAGE_KEYS`
3. Handle errors gracefully

## Data Format

### Simple Values
Store primitives directly as strings:
```typescript
localStorage.setItem(STORAGE_KEYS.SELECTED_FACULTY_ID, '5')
localStorage.setItem(STORAGE_KEYS.LAST_LOGIN_EMAIL, 'user@example.com')
```

### Numbers
Convert to/from strings:
```typescript
// Save
localStorage.setItem(STORAGE_KEYS.SELECTED_FACULTY_ID, id.toString())

// Load
const value = localStorage.getItem(STORAGE_KEYS.SELECTED_FACULTY_ID)
const id = value ? Number(value) : undefined
```

### Complex Objects
Use JSON.stringify/parse:
```typescript
// Save
const data = { facultySlug: 'ist', filters: { degreeType: 'master' } }
localStorage.setItem(STORAGE_KEYS.DEGREE_FILTERS, JSON.stringify(data))

// Load
const stored = localStorage.getItem(STORAGE_KEYS.DEGREE_FILTERS)
const data = stored ? JSON.parse(stored) : null
```

## Migration Strategy

When renaming or consolidating localStorage keys:

1. **Add migration logic** to `userPreferences.migrateFromLegacyFormat()` or create a new migration function
2. **Read old keys**, migrate data to new keys
3. **Remove old keys** after successful migration
4. **Test thoroughly** - localStorage issues are hard to debug in production

Example:
```typescript
// In userPreferences.ts or a migration utility
const legacyFacultyId = localStorage.getItem('selectedFacultyId')
if (legacyFacultyId) {
  localStorage.setItem(STORAGE_KEYS.SELECTED_FACULTY_ID, legacyFacultyId)
  localStorage.removeItem('selectedFacultyId')
}
```

## Quick Reference

| Use Case | Pattern | Example |
|----------|---------|---------|
| Simple preference | Individual key | `SELECTED_FACULTY_ID` |
| User email | Individual key | `LAST_LOGIN_EMAIL` |
| Page filters with context | JSON object | `DEGREE_FILTERS` |
| State per entity, both languages | JSON map keyed by a DB id, never a slug or translated name | `DEGREE_PLAN_STATE` (`utils/planStorage.ts`) |
| Auth token | Individual key | `AUTH_USER` |
| Independent settings | Individual keys | `SELECTED_FACULTY_ID`, `SELECTED_DEGREE_ID` |

## TODO: Gradual Migration

The following areas still use direct localStorage and should be migrated to the storage wrapper:

- [ ] Auth (login email, user session)
- [ ] Magic link auth
- [ ] Announcement banner dismissal
- [ ] Filter storage utilities (degree/course filters)

When migrating, add methods to `~/utils/storage.ts` following the existing pattern.
