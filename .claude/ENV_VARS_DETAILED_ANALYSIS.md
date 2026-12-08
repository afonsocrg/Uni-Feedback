# Environment Variables in React Router 7 SSR - Comprehensive Analysis

## Executive Summary

The PostHog environment variables are **not accessible in Docker** because they use Vite build-time prefixes (`VITE_PUBLIC_*`) which are compiled into the JavaScript bundle during the Docker build phase. Unlike `VITE_API_BASE_URL`, which has special runtime injection handling, PostHog variables lack this runtime mechanism and therefore cannot be changed after deployment without rebuilding the Docker image.

---

## 1. How the System Currently Works

### A. Environment Variable Lifecycle

There are three distinct phases where environment variables can be injected:

#### Phase 1: Build Time (Docker build)
- Vite processes `VITE_*` prefixed variables
- `import.meta.env.VITE_PUBLIC_*` values are replaced in source code
- These values become hardcoded strings in the compiled JavaScript bundle
- Once built, changing `.env.docker` has NO effect on build-time variables

#### Phase 2: Server Runtime (Node.js/Express)
- Server reads from `process.env.*` at startup
- Can access any environment variables passed to the Docker container
- Available in server-side code and in root.tsx's Layout component

#### Phase 3: Client Runtime (Browser)
- Browser JavaScript executes the code
- Can only access `window.ENV` object injected by the server
- Cannot directly access `process.env` or `import.meta.env`

### B. Current Implementation for API_BASE_URL (Works)

**In root.tsx (lines 56-61):**
```typescript
const envScript =
  typeof process !== 'undefined'
    ? `window.ENV = ${JSON.stringify({
        API_BASE_URL: process.env.VITE_API_BASE_URL || 'http://localhost:3001'
      })};`
    : ''
```

This creates a `<script>` tag that injects:
```html
<script>window.ENV = { API_BASE_URL: 'http://localhost:3001' };</script>
```

**In api-client/config.ts (Priority order):**
```typescript
export const API_BASE_URL = (() => {
  // 1. Client-side runtime (injected by SSR)
  if (typeof window !== 'undefined' && (window as any).ENV?.API_BASE_URL) {
    return (window as any).ENV.API_BASE_URL
  }
  
  // 2. Server-side runtime (Docker env vars)
  if (typeof globalThis !== 'undefined' && (globalThis as any).process?.env?.VITE_API_BASE_URL) {
    return (globalThis as any).process.env.VITE_API_BASE_URL
  }
  
  // 3. Build-time fallback (Vite)
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) {
    return import.meta.env.VITE_API_BASE_URL
  }
  
  // 4. Development fallback
  return 'http://localhost:3001'
})()
```

**Result:** API calls use the runtime-injected value, allowing Docker to change the API URL without rebuilding.

### C. Current Implementation for PostHog (Doesn't Work)

**In root.tsx (lines 92-126):**
```typescript
if (typeof window !== 'undefined' && !import.meta.env.DEV) {
  const posthogKey = import.meta.env.VITE_PUBLIC_POSTHOG_KEY      // ← BUILD-TIME ONLY
  const posthogHost = import.meta.env.VITE_PUBLIC_POSTHOG_HOST    // ← BUILD-TIME ONLY
  
  if (!posthogKey || posthogKey === 'your_posthog_api_key_here') {
    console.warn('[PostHog] PostHog API key is not configured...')
    return
  }
  
  posthog.init(posthogKey, {
    api_host: posthogHost,
    // ...
  })
}
```

**Problem:** The code directly accesses `import.meta.env.VITE_PUBLIC_*` which are:
1. Replaced by Vite during the build phase
2. Hardcoded into the compiled JavaScript
3. NOT checked from `window.ENV` or `process.env` at runtime
4. Cannot be changed after Docker image is built

---

## 2. Why PostHog Env Vars Don't Work in Docker

### Technical Root Cause

```
┌─────────────────────────────────────────────────────────────┐
│                   Docker Build Phase                        │
├─────────────────────────────────────────────────────────────┤
│ 1. Reads .env.docker                                        │
│ 2. Sets VITE_PUBLIC_POSTHOG_KEY=phc_xxxx                   │
│ 3. Vite finds all import.meta.env.VITE_PUBLIC_*            │
│ 4. REPLACES them with actual values in compiled JS         │
│ 5. Result: source code becomes:                            │
│    const posthogKey = "phc_xxxx"  ← HARDCODED             │
└─────────────────────────────────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│          Docker Runtime (Container Starts)                  │
├─────────────────────────────────────────────────────────────┤
│ 1. Node.js server starts with fresh env vars               │
│ 2. Server-side code could access process.env.VITE_*        │
│ 3. But JS bundle is ALREADY BUILT with old values         │
│ 4. No mechanism to update the hardcoded "phc_xxxx"        │
│ 5. Browser receives same hardcoded values from build       │
└─────────────────────────────────────────────────────────────┘
                            ↓
└─────────────────────────────────────────────────────────────┐
│     Browser Receives & Executes JS Bundle                   │
├─────────────────────────────────────────────────────────────┤
│ Runs: posthog.init("phc_xxxx_from_build_phase", ...)       │
│ Uses whatever was baked in at build time                   │
└─────────────────────────────────────────────────────────────┘
```

### Key Insight

- **API_BASE_URL works** because the code explicitly checks `process.env` at runtime
- **PostHog doesn't work** because the code directly uses `import.meta.env` which is replaced at build time
- The fix requires the same runtime injection pattern used for API_BASE_URL

---

## 3. How to Fix It

### Solution: Runtime Injection Pattern for PostHog

#### Step 1: Update TypeScript Definitions (env.d.ts)

**Current:**
```typescript
interface RuntimeEnv {
  API_BASE_URL: string
}
```

**Updated:**
```typescript
interface RuntimeEnv {
  API_BASE_URL: string
  POSTHOG_KEY?: string
  POSTHOG_HOST?: string
}
```

#### Step 2: Update root.tsx Layout Component

**Current (lines 56-61):**
```typescript
const envScript =
  typeof process !== 'undefined'
    ? `window.ENV = ${JSON.stringify({
        API_BASE_URL: process.env.VITE_API_BASE_URL || 'http://localhost:3001'
      })};`
    : ''
```

**Updated:**
```typescript
const envScript =
  typeof process !== 'undefined'
    ? `window.ENV = ${JSON.stringify({
        API_BASE_URL: process.env.VITE_API_BASE_URL || 'http://localhost:3001',
        POSTHOG_KEY: process.env.VITE_PUBLIC_POSTHOG_KEY,
        POSTHOG_HOST: process.env.VITE_PUBLIC_POSTHOG_HOST
      })};`
    : ''
```

This injects:
```html
<script>window.ENV = { 
  API_BASE_URL: 'http://localhost:3001',
  POSTHOG_KEY: 'phc_xxxx',
  POSTHOG_HOST: 'https://labs.uni-feedback.com'
};</script>
```

#### Step 3: Update PostHog Initialization

**Current (lines 92-126):**
```typescript
const posthogKey = import.meta.env.VITE_PUBLIC_POSTHOG_KEY
const posthogHost = import.meta.env.VITE_PUBLIC_POSTHOG_HOST
```

**Updated:**
```typescript
// Priority: runtime injection > build-time
const posthogKey = 
  (typeof window !== 'undefined' ? (window as any).ENV?.POSTHOG_KEY : undefined) ||
  import.meta.env.VITE_PUBLIC_POSTHOG_KEY

const posthogHost = 
  (typeof window !== 'undefined' ? (window as any).ENV?.POSTHOG_HOST : undefined) ||
  import.meta.env.VITE_PUBLIC_POSTHOG_HOST
```

Or more elegantly, create a utility function:

**Create app/utils/runtimeEnv.ts:**
```typescript
// Get runtime environment variables injected by SSR
export function getRuntimeEnv<K extends keyof any>(key: K): string | undefined {
  if (typeof window !== 'undefined') {
    return (window as any).ENV?.[key]
  }
  return undefined
}

// Get PostHog configuration with runtime injection support
export function getPostHogConfig() {
  const posthogKey = 
    getRuntimeEnv('POSTHOG_KEY') || 
    import.meta.env.VITE_PUBLIC_POSTHOG_KEY
  
  const posthogHost = 
    getRuntimeEnv('POSTHOG_HOST') || 
    import.meta.env.VITE_PUBLIC_POSTHOG_HOST
  
  return { posthogKey, posthogHost }
}
```

Then in root.tsx:
```typescript
const { posthogKey, posthogHost } = getPostHogConfig()
```

---

## 4. Current Deployment Setup

### Docker Build Flow

**Dockerfile (Multi-stage):**
1. **Builder stage:** Prunes monorepo
2. **Installer stage:** 
   - Installs dependencies
   - Runs `pnpm run build --filter=@uni-feedback/website-ssr`
   - This is where Vite compiles and bakes in `VITE_PUBLIC_*` vars
3. **Runner stage:**
   - Copies built artifacts
   - Runs `node server.js`
   - Server has access to `process.env` from Docker

### Docker Compose Configuration

**docker-compose.yml (lines 46-69):**
```yaml
website-ssr:
  image: uni-feedback-website-ssr:latest
  env_file:
    - apps/website-ssr/.env.docker
  environment:
    DATABASE_URL: postgresql://...
  # Both env_file and env vars available to Node.js as process.env
```

### Environment Files

**Production scenario:**
- `.env.docker` is used during build (affects compiled bundle)
- New `.env.docker` values on container restart are ignored for VITE_* vars
- Solution: Inject at runtime like API_BASE_URL does

---

## 5. Files That Need Changes

### 1. `/apps/website-ssr/env.d.ts`
- Add `POSTHOG_KEY` and `POSTHOG_HOST` to RuntimeEnv interface

### 2. `/apps/website-ssr/app/root.tsx`
- Update Layout component's envScript to include PostHog vars
- Update PostHog initialization to check window.ENV first

### 3. `/apps/website-ssr/.env.example` (Optional)
- Add explanatory comments about runtime injection

### 4. `/apps/website-ssr/.env.docker` (Optional)
- Add explanatory comments about runtime injection

### NOT Required:
- No changes to `vite.config.ts` (already has SSR config)
- No changes to `server/app.ts` (already provides runtime context)
- No changes to Docker or docker-compose files

---

## 6. Testing the Fix

### Local Development
```bash
# With different VITE_PUBLIC_POSTHOG_KEY in .env
bun run dev
# PostHog should initialize with dev key
```

### Docker Build and Run
```bash
# Build with one key in .env.docker
docker-compose up --build

# Check browser console (should see runtime value)
# Open DevTools → Console
# Type: window.ENV
# Should show: { API_BASE_URL: '...', POSTHOG_KEY: '...', POSTHOG_HOST: '...' }

# PostHog should initialize with the injected key
# [PostHog] Successfully initialized  ← Should see this in console
```

### Verification Checklist
- [ ] `window.ENV.POSTHOG_KEY` exists in browser DevTools
- [ ] `window.ENV.POSTHOG_HOST` exists in browser DevTools
- [ ] PostHog console message shows "Successfully initialized"
- [ ] Events appear in PostHog dashboard
- [ ] Changing `.env.docker` and restarting container updates values

---

## 7. Security Implications

### Safe (Public)
- PostHog API key - visible in browser network requests anyway
- PostHog host URL - public endpoint
- API base URL - public endpoint

### What NOT to Inject
- Database passwords
- API secrets
- Authentication tokens
- Private keys

Use:
- Backend proxy for secrets
- Docker secrets for sensitive config
- Environment variables that never touch the frontend

---

## 8. Why This Architecture?

### Why Vite Build-Time Injection Exists
- Performance: Variables known at compile time
- Tree-shaking: Can eliminate unused code paths
- Security: Prevents secrets from being exposed accidentally

### Why Runtime Injection is Needed for Docker
- **Single image, multiple environments:** Build once, deploy to dev/staging/prod
- **No rebuilds:** Change config without Docker image rebuild
- **Cost effective:** Faster deployments, smaller CI/CD overhead

### The Pattern
1. Build with placeholder/default values
2. At runtime (both server and client), read real values
3. Inject into client-side context (`window.ENV`)
4. Client code checks runtime first, falls back to build-time

This is the standard pattern for Docker apps requiring environment-specific configuration.

