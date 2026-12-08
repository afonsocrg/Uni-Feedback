# Implementation Guide: Fix PostHog Runtime Environment Variables

## Overview
This guide provides step-by-step instructions to implement runtime environment variable injection for PostHog, following the same pattern used for API_BASE_URL.

---

## Changes Required

### File 1: `/apps/website-ssr/env.d.ts`

**Location:** Lines 1-15

**Before:**
```typescript
/// <reference types="vite/client" />

// Runtime environment variables injected by SSR
interface RuntimeEnv {
  API_BASE_URL: string
}

declare global {
  interface Window {
    ENV?: RuntimeEnv
  }
}

export {}
```

**After:**
```typescript
/// <reference types="vite/client" />

// Runtime environment variables injected by SSR
interface RuntimeEnv {
  API_BASE_URL: string
  POSTHOG_KEY?: string
  POSTHOG_HOST?: string
}

declare global {
  interface Window {
    ENV?: RuntimeEnv
  }
}

export {}
```

**Changes:**
- Line 5: Add `POSTHOG_KEY?: string`
- Line 6: Add `POSTHOG_HOST?: string`
- Use optional (`?`) because they might be undefined in dev

---

### File 2: `/apps/website-ssr/app/root.tsx`

#### Change 2A: Update Layout Component (lines 56-61)

**Before:**
```typescript
export function Layout({ children }: { children: React.ReactNode }) {
  // Inject runtime environment variables for Docker/SSR
  const envScript =
    typeof process !== 'undefined'
      ? `window.ENV = ${JSON.stringify({
          API_BASE_URL: process.env.VITE_API_BASE_URL || 'http://localhost:3001'
        })};`
      : ''
```

**After:**
```typescript
export function Layout({ children }: { children: React.ReactNode }) {
  // Inject runtime environment variables for Docker/SSR
  const envScript =
    typeof process !== 'undefined'
      ? `window.ENV = ${JSON.stringify({
          API_BASE_URL: process.env.VITE_API_BASE_URL || 'http://localhost:3001',
          POSTHOG_KEY: process.env.VITE_PUBLIC_POSTHOG_KEY,
          POSTHOG_HOST: process.env.VITE_PUBLIC_POSTHOG_HOST
        })};`
      : ''
```

**Changes:**
- Line 60: Add comma after API_BASE_URL line
- Line 61: Add `POSTHOG_KEY: process.env.VITE_PUBLIC_POSTHOG_KEY,`
- Line 62: Add `POSTHOG_HOST: process.env.VITE_PUBLIC_POSTHOG_HOST`

---

#### Change 2B: Update PostHog Initialization (lines 92-126)

**Before:**
```typescript
export default function App() {
  useEffect(() => {
    // Initialize user preferences and handle migration
    userPreferences.initialize()

    // Initialize PostHog (client-side only, disabled in development)
    if (typeof window !== 'undefined' && !import.meta.env.DEV) {
      const posthogKey = import.meta.env.VITE_PUBLIC_POSTHOG_KEY
      const posthogHost = import.meta.env.VITE_PUBLIC_POSTHOG_HOST

      if (!posthogKey || posthogKey === 'your_posthog_api_key_here') {
        console.warn(
          '[PostHog] PostHog API key is not configured. Analytics will not be tracked. ' +
            'Set VITE_PUBLIC_POSTHOG_KEY in your .env file.'
        )
        return
      }

      if (!posthogHost) {
        console.warn(
          '[PostHog] PostHog host is not configured. Analytics will not be tracked. ' +
            'Set VITE_PUBLIC_POSTHOG_HOST in your .env file.'
        )
        return
      }

      try {
        posthog.init(posthogKey, {
          api_host: posthogHost,
          person_profiles: 'identified_only',
          capture_pageview: true,
          capture_pageleave: true,
          defaults: '2025-05-24' // Use 2025 defaults for automatic SPA pageview tracking
        })
        console.log('[PostHog] Successfully initialized')
      } catch (error) {
        console.error('[PostHog] Failed to initialize:', error)
      }
    } else if (import.meta.env.DEV) {
      console.log('[PostHog] Disabled in development mode')
    }
  }, [])
```

**After:**
```typescript
export default function App() {
  useEffect(() => {
    // Initialize user preferences and handle migration
    userPreferences.initialize()

    // Initialize PostHog (client-side only, disabled in development)
    if (typeof window !== 'undefined' && !import.meta.env.DEV) {
      // Priority: runtime injection (Docker/SSR) > build-time
      const posthogKey =
        (window as any).ENV?.POSTHOG_KEY ||
        import.meta.env.VITE_PUBLIC_POSTHOG_KEY
      const posthogHost =
        (window as any).ENV?.POSTHOG_HOST ||
        import.meta.env.VITE_PUBLIC_POSTHOG_HOST

      if (!posthogKey || posthogKey === 'your_posthog_api_key_here') {
        console.warn(
          '[PostHog] PostHog API key is not configured. Analytics will not be tracked. ' +
            'Set VITE_PUBLIC_POSTHOG_KEY in your .env file.'
        )
        return
      }

      if (!posthogHost) {
        console.warn(
          '[PostHog] PostHog host is not configured. Analytics will not be tracked. ' +
            'Set VITE_PUBLIC_POSTHOG_HOST in your .env file.'
        )
        return
      }

      try {
        posthog.init(posthogKey, {
          api_host: posthogHost,
          person_profiles: 'identified_only',
          capture_pageview: true,
          capture_pageleave: true,
          defaults: '2025-05-24' // Use 2025 defaults for automatic SPA pageview tracking
        })
        console.log('[PostHog] Successfully initialized')
      } catch (error) {
        console.error('[PostHog] Failed to initialize:', error)
      }
    } else if (import.meta.env.DEV) {
      console.log('[PostHog] Disabled in development mode')
    }
  }, [])
```

**Changes:**
- Line 100-101: Replace single line with priority check for runtime injection
  ```typescript
  const posthogKey =
    (window as any).ENV?.POSTHOG_KEY ||
    import.meta.env.VITE_PUBLIC_POSTHOG_KEY
  ```
- Line 102-105: Same for posthogHost
  ```typescript
  const posthogHost =
    (window as any).ENV?.POSTHOG_HOST ||
    import.meta.env.VITE_PUBLIC_POSTHOG_HOST
  ```

---

## Summary of Changes

| File | Lines | Change | Why |
|------|-------|--------|-----|
| `env.d.ts` | 5-6 | Add `POSTHOG_KEY` and `POSTHOG_HOST` to RuntimeEnv | TypeScript type safety |
| `root.tsx` | 60-62 | Add PostHog vars to envScript JSON object | Inject from process.env into window.ENV |
| `root.tsx` | 100-105 | Check window.ENV before import.meta.env | Prioritize runtime injection |

---

## Testing Instructions

### Step 1: Apply Changes
1. Update the three locations in the files as shown above
2. Run `bun run format` to format code
3. Run `bun run type-check` to verify TypeScript

### Step 2: Test Locally
```bash
cd apps/website-ssr

# Development mode
bun run dev
# Open DevTools → Console
# Type: window.ENV
# Should show all three properties: API_BASE_URL, POSTHOG_KEY, POSTHOG_HOST
```

### Step 3: Test in Docker
```bash
# From project root
docker-compose up --build

# Wait for website-ssr to start
# Open http://localhost:3000 in browser
# Open DevTools → Console
# Type: window.ENV
# Should show injected values from .env.docker

# Change a value in .env.docker and restart:
docker-compose down
docker-compose up

# Values should reflect the new .env.docker settings
```

### Step 4: Verify PostHog Initialization
In browser DevTools Console, you should see:
```
[PostHog] Successfully initialized
```

NOT:
```
[PostHog] PostHog API key is not configured
```

---

## How It Works After Fix

### Data Flow

```
┌─────────────────────────────────────────────────────────────┐
│  1. Docker Startup                                          │
│  - Reads VITE_PUBLIC_POSTHOG_KEY from .env.docker          │
│  - Passes to Node.js as process.env.VITE_PUBLIC_POSTHOG_KEY│
└─────────────────────────────────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│  2. Server-Side Rendering (root.tsx Layout)                 │
│  - Reads process.env.VITE_PUBLIC_POSTHOG_KEY               │
│  - Injects into HTML via <script> tag                       │
│  - HTML now contains: window.ENV = {..., POSTHOG_KEY: ...} │
└─────────────────────────────────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│  3. Browser Executes Script                                 │
│  - window.ENV.POSTHOG_KEY is now available                 │
│  - window.ENV.POSTHOG_HOST is now available                │
└─────────────────────────────────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│  4. PostHog Initialization (root.tsx App)                   │
│  - Checks: window.ENV?.POSTHOG_KEY (FOUND!)               │
│  - Falls back to: import.meta.env.VITE_PUBLIC_POSTHOG_KEY  │
│  - Uses runtime value from window.ENV                       │
│  - posthog.init(posthogKey, ...)                            │
└─────────────────────────────────────────────────────────────┘
```

### Key Advantage
- **Same Docker image can be deployed to multiple environments**
- Change `.env.docker` values → restart container → new PostHog config
- No rebuild needed, no rebuilding at deployment time

---

## Rollback (if needed)

If you need to revert, simply undo the changes to the three locations. The app will fall back to build-time values.

---

## Additional Notes

### Why Not Use a Utility Function?

While the analysis document showed a potential `getRuntimeEnv` utility, for this case inline checks are clearer because:
1. Only used in two places
2. Simple one-liner checks
3. Reduces indirection
4. Easier to understand at a glance

If you expand this pattern to more components, consider extracting to `app/utils/runtimeEnv.ts`.

### Future Extensibility

To add more runtime-injected variables in future:

1. Add to `env.d.ts` RuntimeEnv interface
2. Add to envScript JSON in root.tsx Layout
3. Check `window.ENV` in code before `import.meta.env`

The pattern is now established and easy to extend.

