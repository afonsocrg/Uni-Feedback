# Environment Variables in React Router 7 SSR - Analysis Index

This analysis explains why PostHog environment variables don't work in Docker and how to fix it.

## Documents Overview

### 1. ENV_VARS_ANALYSIS_SUMMARY.md (Start Here)
**Length:** 10 minutes read  
**Best for:** Quick understanding of the problem and solution

Contains:
- Quick summary of the problem
- Problem statement table
- Root cause explanation
- Solution: 3 code changes (with code)
- How it works (data flow diagram)
- Testing instructions
- Architecture explanation
- FAQ

**Read this first if you:** Want a quick overview and immediate understanding

---

### 2. ENV_VARS_DETAILED_ANALYSIS.md (Deep Dive)
**Length:** 15 minutes read  
**Best for:** Understanding the full context and architecture

Contains:
- Complete environment variable lifecycle
- How API_BASE_URL works (current)
- How PostHog works (broken)
- Why PostHog env vars don't work in Docker (technical root cause)
- Docker build flow diagram
- Security implications
- Why this architecture exists

**Read this if you:** Want complete technical understanding of how the system works

---

### 3. ENV_VARS_IMPLEMENTATION_GUIDE.md (Step-by-Step)
**Length:** 5 minutes read  
**Best for:** Implementing the fix

Contains:
- Exact code changes (before/after)
- Line numbers
- What to change in each file
- Summary table of changes
- Step-by-step testing instructions
- Data flow after the fix
- Rollback instructions

**Read this if you:** Ready to implement the fix, need exact code to change

---

### 4. ENV_VARS_VISUAL_COMPARISON.md (Visual Learning)
**Length:** 8 minutes read  
**Best for:** Understanding the difference visually

Contains:
- ASCII flow diagrams showing current vs desired
- Side-by-side code comparison
- Visual representation of the problem
- Visual representation of the fix
- Before/after verification examples
- Key differences summary table

**Read this if you:** Learn better with diagrams and visual comparisons

---

## Quick Reference

### The Problem
PostHog environment variables (`VITE_PUBLIC_POSTHOG_KEY` and `VITE_PUBLIC_POSTHOG_HOST`) are compiled into the JavaScript bundle at Docker build time. This means:
- Cannot change PostHog config without rebuilding the Docker image
- Changing `.env.docker` and restarting has no effect
- Must rebuild entire image to switch PostHog instances (dev vs prod)

### Why API_BASE_URL Works
- Has explicit runtime injection in root.tsx
- Checks `window.ENV` before `import.meta.env`
- Reads from `process.env` at server runtime
- Can change without rebuilding Docker

### The Fix
Apply the same runtime injection pattern to PostHog:

**File 1: `env.d.ts`** (1 change)
- Add `POSTHOG_KEY?: string` and `POSTHOG_HOST?: string` to RuntimeEnv interface

**File 2: `app/root.tsx`** (2 changes)
- Inject PostHog vars into window.ENV in Layout component
- Check `window.ENV` before `import.meta.env` in PostHog initialization

### Result
- Same Docker image works in dev, staging, production
- Change `.env.docker` values
- Restart container
- New PostHog config takes effect immediately
- No rebuild needed

---

## Decision Tree: Which Document to Read?

```
Start here: ENV_VARS_ANALYSIS_SUMMARY.md
    │
    ├─ Want more technical details?
    │  └─→ Read ENV_VARS_DETAILED_ANALYSIS.md
    │
    ├─ Ready to implement?
    │  └─→ Read ENV_VARS_IMPLEMENTATION_GUIDE.md
    │
    ├─ Learn better with visuals?
    │  └─→ Read ENV_VARS_VISUAL_COMPARISON.md
    │
    └─ All of the above?
       └─→ Read in this order:
           1. SUMMARY (overview)
           2. DETAILED_ANALYSIS (deep dive)
           3. VISUAL_COMPARISON (visual understanding)
           4. IMPLEMENTATION_GUIDE (step-by-step)
```

---

## Files Being Analyzed

| File | Current Status | What Needs Fixing |
|------|---|---|
| `/apps/website-ssr/env.d.ts` | Incomplete | Add POSTHOG_KEY and POSTHOG_HOST types |
| `/apps/website-ssr/app/root.tsx` | Partial | Add PostHog injection and window.ENV checks |
| `/apps/website-ssr/server/app.ts` | Good | No changes needed |
| `/apps/website-ssr/vite.config.ts` | Good | No changes needed |
| `/packages/api-client/src/config.ts` | Reference | Shows the working pattern |

---

## Key Insights

1. **Build-time vs Runtime**
   - Vite replaces `import.meta.env.VITE_*` at build time
   - These values become hardcoded in compiled JavaScript
   - Must use runtime injection for Docker flexibility

2. **The Pattern That Works**
   - Server reads `process.env` at startup
   - Injects values into HTML via `window.ENV`
   - Client code checks `window.ENV` first
   - Falls back to `import.meta.env` if needed

3. **Cost of Not Fixing**
   - Cannot change PostHog config per environment
   - Need separate Docker images for dev/staging/prod
   - Slow deployment pipeline
   - Risk of data going to wrong PostHog instance

4. **Cost of Fixing**
   - 3 small code changes
   - 15 minutes of work
   - Tested pattern (already works for API_BASE_URL)
   - Zero breaking changes

---

## Implementation Checklist

- [ ] Read ENV_VARS_ANALYSIS_SUMMARY.md
- [ ] Understand the problem (why PostHog doesn't work)
- [ ] Understand the solution (runtime injection pattern)
- [ ] Read ENV_VARS_IMPLEMENTATION_GUIDE.md
- [ ] Make changes to env.d.ts
- [ ] Make changes to app/root.tsx (2 locations)
- [ ] Run `bun run format`
- [ ] Run `bun run type-check`
- [ ] Test locally with `bun run dev`
- [ ] Verify window.ENV in browser console
- [ ] Test Docker with `docker-compose up --build`
- [ ] Verify window.ENV shows correct values
- [ ] Test config change without rebuild

---

## Related Files in Repository

**Currently Working:**
- `/apps/website-ssr/RUNTIME_ENV.md` - Explains the runtime injection approach
- `/apps/website-ssr/.env.example` - Example environment variables
- `/apps/website-ssr/.env.docker` - Docker environment variables
- `/docker-compose.yml` - Docker setup with env_file configuration

**For Reference:**
- `/packages/api-client/src/config.ts` - Working example of runtime env checking
- `/packages/api-client/src/utils.ts` - Uses the API_BASE_URL pattern

---

## Next Steps

1. Choose a document to start (use decision tree above)
2. Read and understand the problem
3. Review the implementation guide
4. Apply the 3 code changes
5. Test locally
6. Test with Docker
7. Deploy with confidence!

---

## Document Statistics

| Document | Size | Read Time | Difficulty |
|----------|------|-----------|-----------|
| SUMMARY | 10KB | 10 min | Easy |
| DETAILED_ANALYSIS | 13KB | 15 min | Medium |
| IMPLEMENTATION_GUIDE | 11KB | 5 min | Easy |
| VISUAL_COMPARISON | 13KB | 8 min | Easy |
| **Total** | **47KB** | **38 min** | Mixed |

---

## Questions?

Each document includes a "Questions" section with common FAQs. Check there first before asking.

Common questions covered:
- Why does API_BASE_URL work but PostHog doesn't?
- Why not just change it at build time?
- Do I need to rebuild Docker after changing .env.docker?
- Will this break anything?

---

## Credits

Analysis created: November 4, 2025
Repository: uni-feedback
Focus: React Router 7 SSR with Docker deployment
Pattern: Runtime environment variable injection

