# Visual Comparison: API_BASE_URL vs PostHog Environment Variables

## The Problem in Pictures

### How API_BASE_URL Works (CORRECT PATTERN)

```
DEVELOPMENT PHASE
┌────────────────────────────────────────────────────────────────┐
│ .env file                                                      │
│ VITE_API_BASE_URL=http://localhost:3001                       │
└────────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────────────┐
│ packages/api-client/src/config.ts                            │
│                                                                │
│ export const API_BASE_URL = (() => {                         │
│   // 1. CHECK RUNTIME FIRST ← RUNTIME INJECTION               │
│   if (typeof window !== 'undefined' &&                       │
│       (window as any).ENV?.API_BASE_URL)                     │
│     return (window as any).ENV.API_BASE_URL                  │
│   // 2. Fall back to build-time                               │
│   return import.meta.env.VITE_API_BASE_URL                   │
│ })()                                                           │
└────────────────────────────────────────────────────────────────┘
                            │
                            ▼
DOCKER BUILD PHASE
┌────────────────────────────────────────────────────────────────┐
│ Dockerfile builds with VITE_API_BASE_URL=http://localhost:3001 │
│ (gets baked into bundle as fallback value)                     │
└────────────────────────────────────────────────────────────────┘
                            │
                            ▼
DOCKER RUNTIME PHASE
┌────────────────────────────────────────────────────────────────┐
│ .env.docker file                                               │
│ VITE_API_BASE_URL=http://api:3001                             │
│                      │                                        │
│ Container starts → Node.js reads from process.env             │
│                      │                                        │
│                      ▼                                        │
│ root.tsx Layout injects:                                      │
│ window.ENV = { API_BASE_URL: process.env.VITE_API_BASE_URL } │
│ window.ENV = { API_BASE_URL: "http://api:3001" }            │
└────────────────────────────────────────────────────────────────┘
                            │
                            ▼
BROWSER EXECUTES
┌────────────────────────────────────────────────────────────────┐
│ config.ts checks window.ENV.API_BASE_URL first                │
│ FOUND! Uses "http://api:3001"                                 │
│                                                                │
│ Result: API calls go to the correct endpoint                  │
│ Can change Docker config without rebuild ✓                    │
└────────────────────────────────────────────────────────────────┘
```

---

### How PostHog Currently Works (BROKEN PATTERN)

```
DEVELOPMENT PHASE
┌────────────────────────────────────────────────────────────────┐
│ .env file                                                      │
│ VITE_PUBLIC_POSTHOG_KEY=phc_dev123                            │
└────────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────────────┐
│ app/root.tsx (PostHog Initialization)                        │
│                                                                │
│ const posthogKey = import.meta.env.VITE_PUBLIC_POSTHOG_KEY   │
│                    ↑                                           │
│     DIRECT BUILD-TIME ACCESS (NO RUNTIME FALLBACK)           │
└────────────────────────────────────────────────────────────────┘
                            │
                            ▼
DOCKER BUILD PHASE
┌────────────────────────────────────────────────────────────────┐
│ Dockerfile builds with VITE_PUBLIC_POSTHOG_KEY=phc_dev123    │
│ Vite replaces import.meta.env.VITE_PUBLIC_POSTHOG_KEY        │
│ in source code with literal string "phc_dev123"              │
│                                                                │
│ Result in compiled JavaScript:                                │
│ const posthogKey = "phc_dev123"  ← HARDCODED IN BUNDLE      │
│                                                                │
│ Bundle is locked in with dev key!                            │
└────────────────────────────────────────────────────────────────┘
                            │
                            ▼
DOCKER RUNTIME PHASE
┌────────────────────────────────────────────────────────────────┐
│ .env.docker file                                               │
│ VITE_PUBLIC_POSTHOG_KEY=phc_prod456  ← Different key!        │
│                      │                                        │
│ Container starts → Node.js reads from process.env             │
│ But... the JavaScript bundle was ALREADY compiled            │
│ with "phc_dev123" hardcoded in it                            │
│                                                                │
│ No way to update the value without rebuilding!               │
└────────────────────────────────────────────────────────────────┘
                            │
                            ▼
BROWSER EXECUTES
┌────────────────────────────────────────────────────────────────┐
│ JavaScript executes hardcoded value from build time:          │
│ posthog.init("phc_dev123", ...)                              │
│                                                                │
│ Result: Uses dev PostHog with prod data = WRONG!             │
│ Cannot change Docker config without rebuild ✗                │
└────────────────────────────────────────────────────────────────┘
```

---

## Side-by-Side Code Comparison

### API_BASE_URL: The Correct Pattern

```typescript
// 1. In packages/api-client/src/config.ts (CHECKS RUNTIME FIRST)
export const API_BASE_URL = (() => {
  // Priority 1: Check window.ENV (injected at runtime by root.tsx)
  if (typeof window !== 'undefined' && (window as any).ENV?.API_BASE_URL) {
    return (window as any).ENV.API_BASE_URL  // ← Runtime value!
  }
  
  // Priority 2: Fall back to build-time value
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) {
    return import.meta.env.VITE_API_BASE_URL
  }
  
  return 'http://localhost:3001'
})()

// 2. In app/root.tsx Layout (INJECTS INTO WINDOW.ENV)
const envScript = `window.ENV = ${JSON.stringify({
  API_BASE_URL: process.env.VITE_API_BASE_URL || 'http://localhost:3001'
})};`

// 3. Result: API calls use runtime value
const url = `${API_BASE_URL}${endpoint}`  // Uses injected value!
```

### PostHog: The Broken Pattern

```typescript
// 1. In app/root.tsx (ONLY CHECKS BUILD-TIME)
const posthogKey = import.meta.env.VITE_PUBLIC_POSTHOG_KEY  // ← HARDCODED!

// 2. No runtime injection like API_BASE_URL has
// The envScript doesn't include PostHog variables!
const envScript = `window.ENV = ${JSON.stringify({
  API_BASE_URL: process.env.VITE_API_BASE_URL || 'http://localhost:3001'
  // ← PostHog keys NOT included!
})};`

// 3. Result: PostHog uses whatever was baked in at build time
posthog.init(posthogKey, {  // ← Uses hardcoded value from build!
  api_host: posthogHost,
})
```

---

## The Fix: Apply API_BASE_URL Pattern to PostHog

### Step 1: Inject into window.ENV (root.tsx Layout)

```diff
  const envScript =
    typeof process !== 'undefined'
      ? `window.ENV = ${JSON.stringify({
          API_BASE_URL: process.env.VITE_API_BASE_URL || 'http://localhost:3001',
+         POSTHOG_KEY: process.env.VITE_PUBLIC_POSTHOG_KEY,
+         POSTHOG_HOST: process.env.VITE_PUBLIC_POSTHOG_HOST
        })};`
      : ''
```

**Effect:**
```html
Before: <script>window.ENV = { API_BASE_URL: 'http://localhost:3001' };</script>
After:  <script>window.ENV = { API_BASE_URL: 'http://localhost:3001', POSTHOG_KEY: 'phc_...', POSTHOG_HOST: 'https://...' };</script>
```

### Step 2: Check window.ENV before import.meta.env (root.tsx App)

```diff
- const posthogKey = import.meta.env.VITE_PUBLIC_POSTHOG_KEY
+ const posthogKey =
+   (window as any).ENV?.POSTHOG_KEY ||
+   import.meta.env.VITE_PUBLIC_POSTHOG_KEY
```

**Effect:**
```typescript
Before: posthogKey = "phc_dev123"  (always hardcoded)
After:  posthogKey = "phc_prod456" (reads from window.ENV at runtime)
```

### Step 3: Update TypeScript definitions (env.d.ts)

```diff
  interface RuntimeEnv {
    API_BASE_URL: string
+   POSTHOG_KEY?: string
+   POSTHOG_HOST?: string
  }
```

---

## Verification: How to Check It Works

### Before Fix
```javascript
// In browser DevTools Console
window.ENV
// Output: { API_BASE_URL: 'http://api:3001' }
// PostHog key NOT in window.ENV
```

### After Fix
```javascript
// In browser DevTools Console
window.ENV
// Output: {
//   API_BASE_URL: 'http://api:3001',
//   POSTHOG_KEY: 'phc_...',
//   POSTHOG_HOST: 'https://...'
// }
```

---

## Key Differences Summary

| Aspect | API_BASE_URL (Working) | PostHog (Broken) | Fix |
|--------|----------------------|------------------|-----|
| **Checks Runtime?** | Yes (window.ENV first) | No | Add window.ENV check |
| **Injected to window.ENV?** | Yes | No | Inject in root.tsx |
| **Can change in Docker?** | Yes | No | Enables it |
| **Rebuild needed for config change?** | No | Yes | No (after fix) |
| **Used by multiple apps?** | Yes (API client) | No | Single app, same pattern |

---

## Why This Matters

Without the fix:
- Deploy production build
- Update `.env.docker` with new PostHog key
- Restart containers
- PostHog still uses old key from build time
- Analytics goes to wrong place
- Have to rebuild Docker image

With the fix:
- Deploy production build (works for ANY config)
- Update `.env.docker` with new PostHog key
- Restart containers
- PostHog immediately uses new key
- Analytics goes to correct place
- No rebuild needed

**Cost:** 2 hours of engineering × $X = wasted time/money
**Benefit:** Same Docker image works in dev, staging, prod without rebuilds

