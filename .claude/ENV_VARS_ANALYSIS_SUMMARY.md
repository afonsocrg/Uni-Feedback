# Environment Variables in React Router 7 SSR - Complete Analysis & Fix Guide

## Quick Summary

The PostHog environment variables don't work in Docker because they're **compiled at build time** into the JavaScript bundle, making them immutable at runtime. The API_BASE_URL **does work** because there's explicit runtime injection logic. The fix is to apply the same runtime injection pattern to PostHog.

**Time to fix:** 5 minutes  
**Files to change:** 2 files, 3 locations  
**Risk level:** Minimal (non-breaking, follows existing pattern)

---

## Problem Statement

| Variable | Current Status | Issue | Impact |
|----------|---|---|---|
| `VITE_API_BASE_URL` | Works | Uses runtime injection pattern | Can change config without rebuilding Docker image |
| `VITE_PUBLIC_POSTHOG_KEY` | Broken | Only checks build-time value | Cannot change PostHog key without rebuilding |
| `VITE_PUBLIC_POSTHOG_HOST` | Broken | Only checks build-time value | Cannot change PostHog host without rebuilding |

**Real-world scenario:**
1. Build Docker image in dev with `VITE_PUBLIC_POSTHOG_KEY=phc_dev`
2. Deploy to production
3. Change `.env.docker` to `VITE_PUBLIC_POSTHOG_KEY=phc_prod`
4. Restart container
5. Result: PostHog still uses dev key (wrong!)
6. Analytics data goes to dev PostHog instance
7. Have to rebuild Docker image to fix it

---

## Root Cause: Build Time vs Runtime

### How Vite Works

```
VITE_API_BASE_URL=http://localhost:3001   ← In .env

During build:
import.meta.env.VITE_API_BASE_URL
    ↓
Vite replaces with: "http://localhost:3001"
    ↓
Hardcoded into compiled JavaScript bundle
```

### The Solution Pattern (Already Used for API_BASE_URL)

```
1. Read from process.env at runtime (server-side)
2. Inject into window.ENV (HTML script tag)
3. Client code checks window.ENV first
4. Falls back to import.meta.env if window.ENV not available
```

This allows:
- Build Docker image once with any config
- Change `.env.docker` values
- Restart container
- New values take effect immediately
- No rebuild needed

---

## Solution: 3 Code Changes

### Change 1: Update TypeScript Definitions

**File:** `/apps/website-ssr/env.d.ts`

Add two lines to the RuntimeEnv interface:
```typescript
interface RuntimeEnv {
  API_BASE_URL: string
  POSTHOG_KEY?: string          // ← Add this
  POSTHOG_HOST?: string         // ← Add this
}
```

### Change 2: Inject PostHog Vars into window.ENV

**File:** `/apps/website-ssr/app/root.tsx` (Layout function, around line 56)

Update the envScript JSON:
```typescript
const envScript =
  typeof process !== 'undefined'
    ? `window.ENV = ${JSON.stringify({
        API_BASE_URL: process.env.VITE_API_BASE_URL || 'http://localhost:3001',
        POSTHOG_KEY: process.env.VITE_PUBLIC_POSTHOG_KEY,     // ← Add this
        POSTHOG_HOST: process.env.VITE_PUBLIC_POSTHOG_HOST    // ← Add this
      })};`
    : ''
```

### Change 3: Check window.ENV Before import.meta.env

**File:** `/apps/website-ssr/app/root.tsx` (App function, around line 93-94)

Update PostHog initialization:
```typescript
// OLD:
// const posthogKey = import.meta.env.VITE_PUBLIC_POSTHOG_KEY
// const posthogHost = import.meta.env.VITE_PUBLIC_POSTHOG_HOST

// NEW:
const posthogKey =
  (window as any).ENV?.POSTHOG_KEY ||
  import.meta.env.VITE_PUBLIC_POSTHOG_KEY

const posthogHost =
  (window as any).ENV?.POSTHOG_HOST ||
  import.meta.env.VITE_PUBLIC_POSTHOG_HOST
```

---

## How It Works

### Data Flow (After Fix)

```
1. Docker Start
   └─ Reads .env.docker: VITE_PUBLIC_POSTHOG_KEY=phc_prod

2. Node.js Server (root.tsx Layout)
   └─ Reads process.env.VITE_PUBLIC_POSTHOG_KEY
   └─ Injects into HTML: <script>window.ENV={POSTHOG_KEY:'phc_prod'}</script>

3. Browser Receives HTML
   └─ Executes script
   └─ window.ENV is now available

4. React App Initializes (root.tsx App)
   └─ Checks window.ENV?.POSTHOG_KEY
   └─ FOUND! Uses runtime value
   └─ posthog.init('phc_prod', ...)

5. Result
   └─ PostHog is initialized with runtime value
   └─ Can change without rebuilding!
```

---

## Testing the Fix

### Local Test
```bash
cd apps/website-ssr
bun run dev

# In browser DevTools console:
window.ENV
# Should show: { API_BASE_URL: '...', POSTHOG_KEY: 'phc_...', POSTHOG_HOST: '...' }
```

### Docker Test
```bash
docker-compose up --build

# In browser DevTools console (http://localhost:3000):
window.ENV
# Should show runtime values from .env.docker

# Change .env.docker
# Restart: docker-compose down && docker-compose up
# Values should update without rebuild!
```

---

## Why This Works

### Why API_BASE_URL Works (Current)

In `packages/api-client/src/config.ts`:
```typescript
if (typeof window !== 'undefined' && (window as any).ENV?.API_BASE_URL) {
  return (window as any).ENV.API_BASE_URL  // ← Checks window.ENV first!
}
return import.meta.env.VITE_API_BASE_URL   // ← Falls back to build-time
```

In `app/root.tsx`:
```typescript
const envScript = `window.ENV = ${JSON.stringify({
  API_BASE_URL: process.env.VITE_API_BASE_URL || 'http://localhost:3001'  // ← Injects into window.ENV
})};`
```

### Why PostHog Doesn't Work (Current)

In `app/root.tsx`:
```typescript
const posthogKey = import.meta.env.VITE_PUBLIC_POSTHOG_KEY  // ← No window.ENV check!
```

The `envScript` doesn't include PostHog variables, so they're never injected.

### After the Fix

Apply the same pattern to PostHog as API_BASE_URL:
1. Inject POSTHOG_KEY and POSTHOG_HOST into window.ENV
2. Check window.ENV before import.meta.env in PostHog init code
3. Done!

---

## Architecture: Why This Approach?

### Problem with Pure Build-Time Variables
```
Docker Image Built         Container Started         Changed .env.docker?
      ↓                          ↓                            ↓
Values baked in        Values cannot change      → No effect (already compiled)
```

### Solution: Runtime Injection
```
Docker Image Built         Container Started         Changed .env.docker?
      ↓                          ↓                            ↓
Fallback values       Runtime values injected    → New config! (read from process.env)
```

### Use Case: Multiple Environments

**Without fix:**
- Dev build: `VITE_PUBLIC_POSTHOG_KEY=phc_dev` → Baked in → Can only use in dev
- Prod build: `VITE_PUBLIC_POSTHOG_KEY=phc_prod` → Baked in → Can only use in prod
- Result: Need 2 Docker images

**With fix:**
- Single build with runtime injection → Works in dev, staging, prod
- Change `.env.docker` → Restart container → New config
- Result: 1 Docker image for all environments

---

## Security Note

PostHog keys are safe to inject because:
- Public, visible in browser network requests
- Not a secret (JS is already sent to browser)
- Safe for frontend use

Never inject:
- Database passwords
- API secrets
- Authentication tokens
- Private keys

Use backend proxy or Docker secrets for those.

---

## Files Overview

### Current Relevant Files

```
apps/website-ssr/
├── app/root.tsx                          ← Changes here (2 places)
├── env.d.ts                              ← Changes here (1 place)
├── server/app.ts                         ← No changes (already set up)
├── vite.config.ts                        ← No changes (already set up)
├── .env.example                          ← Optional documentation
└── .env.docker                           ← No changes (will work after fix)

packages/api-client/src/
├── config.ts                             ← Reference (shows working pattern)
└── utils.ts                              ← Uses config.ts values
```

### What Currently Works

- `config.ts`: Has the pattern we need to copy (checks window.ENV, then import.meta.env)
- `root.tsx` Layout: Already injects API_BASE_URL into window.ENV
- `vite.config.ts`: Already configured for SSR with proper noExternal settings
- `server/app.ts`: Already provides Express context at runtime

### What Needs Fixing

- `env.d.ts`: Missing POSTHOG_* types
- `root.tsx` Layout: Missing POSTHOG_* injection
- `root.tsx` App: Missing window.ENV check for PostHog

---

## Verification Checklist

After applying the fix:

- [ ] Files updated and formatted (`bun run format`)
- [ ] TypeScript passes (`bun run type-check`)
- [ ] Local dev works (`bun run dev` in website-ssr)
- [ ] window.ENV has all 3 properties in browser console
- [ ] [PostHog] Successfully initialized appears in console
- [ ] Docker build succeeds
- [ ] Docker container starts without errors
- [ ] window.ENV shows runtime values from .env.docker
- [ ] Changing .env.docker and restarting updates values

---

## Implementation Time

- Reading and understanding: 5 minutes
- Making changes: 2 minutes
- Testing locally: 3 minutes
- Testing Docker: 5 minutes
- Total: ~15 minutes

---

## Next Steps

1. Read the detailed analysis in "analysis.md"
2. Follow exact code changes in "implementation_guide.md"
3. Review visual comparison in "visual_comparison.md"
4. Apply the 3 code changes
5. Test locally and in Docker
6. Deploy with confidence!

---

## Questions?

### Why does API_BASE_URL work but PostHog doesn't?

API_BASE_URL has explicit runtime injection:
1. Value injected into window.ENV in root.tsx
2. config.ts checks window.ENV first
3. PostHog missing both steps

### Why not just change it at build time?

Because we want one Docker image for all environments. Build-time variables mean one image per environment (dev, staging, prod).

### Do I need to rebuild Docker after changing .env.docker?

No! After this fix:
- Change .env.docker
- Run: `docker-compose down && docker-compose up`
- New config takes effect immediately
- No rebuild needed

### Will this break anything?

No. The fix:
- Only adds new code, doesn't remove anything
- Falls back to old build-time value if window.ENV not set
- Uses pattern already proven by API_BASE_URL
- Completely backward compatible

