# Environment Variables Analysis - Start Here

This directory contains a comprehensive analysis of how environment variables are handled in the React Router 7 SSR setup for the uni-feedback project, specifically focusing on why PostHog environment variables don't work in Docker and how to fix it.

## Analysis Documents

### Quick Navigation

**New to this analysis?**
1. Start with: `ENV_VARS_ANALYSIS_SUMMARY.md` (10 min read)
2. Then read: `ENV_VARS_IMPLEMENTATION_GUIDE.md` (5 min read)
3. Implement the 3 code changes

**Want more technical depth?**
1. Read: `ENV_VARS_DETAILED_ANALYSIS.md` (15 min read)
2. Then: `ENV_VARS_VISUAL_COMPARISON.md` (8 min read)
3. Finally: `ENV_VARS_IMPLEMENTATION_GUIDE.md` (5 min read)

**Visual learner?**
1. Read: `ENV_VARS_VISUAL_COMPARISON.md` (8 min read)
2. Then: `ENV_VARS_ANALYSIS_SUMMARY.md` (10 min read)
3. Finally: `ENV_VARS_IMPLEMENTATION_GUIDE.md` (5 min read)

---

## Document Directory

| File | Size | Time | Purpose |
|------|------|------|---------|
| **README_START_HERE.md** | - | - | This file - navigation guide |
| **ENV_VARS_ANALYSIS_INDEX.md** | 7.1 KB | - | Overview and decision tree |
| **ENV_VARS_ANALYSIS_SUMMARY.md** | 9.7 KB | 10 min | Quick problem/solution overview |
| **ENV_VARS_DETAILED_ANALYSIS.md** | 13 KB | 15 min | Complete technical analysis |
| **ENV_VARS_IMPLEMENTATION_GUIDE.md** | 11 KB | 5 min | Step-by-step fix implementation |
| **ENV_VARS_VISUAL_COMPARISON.md** | 13 KB | 8 min | Diagrams and visual comparisons |

---

## The Problem (In 30 Seconds)

PostHog environment variables are compiled into the JavaScript bundle at Docker build time. Unlike API_BASE_URL (which uses runtime injection), PostHog can't be reconfigured without rebuilding the Docker image.

**Result:** Cannot use the same Docker image in dev, staging, and production.

---

## The Solution (In 30 Seconds)

Apply the same runtime injection pattern used for API_BASE_URL to PostHog.

**Changes needed:**
- Update `env.d.ts` to add POSTHOG_KEY and POSTHOG_HOST types
- Update `app/root.tsx` to inject PostHog vars into `window.ENV`
- Update `app/root.tsx` to check `window.ENV` before `import.meta.env` for PostHog

**Time:** 15 minutes, 3 code changes

---

## Files Being Fixed

| File | Changes | Lines |
|------|---------|-------|
| `/apps/website-ssr/env.d.ts` | Add 2 types | 5-6 |
| `/apps/website-ssr/app/root.tsx` | Inject PostHog vars | ~60-62 |
| `/apps/website-ssr/app/root.tsx` | Check window.ENV | ~93-105 |

---

## Why This Works

**Current (API_BASE_URL - Working):**
```
process.env → root.tsx injects into window.ENV → Client checks window.ENV first
```

**Current (PostHog - Broken):**
```
Build-time only → Direct import.meta.env access → Cannot change at runtime
```

**After Fix (PostHog - Will Work):**
```
process.env → root.tsx injects into window.ENV → Client checks window.ENV first
```

---

## Quick Start

### For Developers Who Just Want to Know the Gist

1. Read `ENV_VARS_ANALYSIS_SUMMARY.md` (10 min)
2. Check `ENV_VARS_IMPLEMENTATION_GUIDE.md` for code changes (5 min)
3. Apply 3 code changes
4. Test locally and in Docker
5. Done!

### For Tech Leads / Architects

1. Read `ENV_VARS_DETAILED_ANALYSIS.md` for full context (15 min)
2. Review `ENV_VARS_VISUAL_COMPARISON.md` for diagrams (8 min)
3. Review the implementation approach
4. Decide on rollout strategy

### For Code Reviewers

1. Check `ENV_VARS_IMPLEMENTATION_GUIDE.md` for exact changes (5 min)
2. Verify against the code files
3. Check testing section
4. Approve implementation

---

## Testing Checklist

After implementing the fix:

- [ ] Local dev test: `bun run dev` and verify `window.ENV` in console
- [ ] Type check: `bun run type-check` passes
- [ ] Format check: `bun run format` passes
- [ ] Docker build: `docker-compose up --build` succeeds
- [ ] Runtime test: Verify `window.ENV` shows values from `.env.docker`
- [ ] Config change test: Edit `.env.docker`, restart (no rebuild), verify values update
- [ ] PostHog test: Console shows "[PostHog] Successfully initialized"

---

## Key Files Being Analyzed

```
apps/website-ssr/
├── env.d.ts                    ← Change this (add types)
├── app/root.tsx                ← Change this (2 places)
├── server/app.ts               ← Reference (already correct)
├── vite.config.ts              ← Reference (already correct)
├── Dockerfile                  ← Reference (already correct)
├── RUNTIME_ENV.md              ← Reference (documents the approach)
├── .env.example                ← Reference (example config)
└── .env.docker                 ← Reference (Docker config)

packages/api-client/src/
├── config.ts                   ← Reference (shows working pattern)
└── utils.ts                    ← Reference (uses API_BASE_URL)
```

---

## Learning Path

### Path 1: Fast Track (15 minutes)
1. Read SUMMARY (10 min)
2. Read IMPLEMENTATION_GUIDE (5 min)
3. Implement

### Path 2: Balanced (28 minutes)
1. Read SUMMARY (10 min)
2. Read VISUAL_COMPARISON (8 min)
3. Read IMPLEMENTATION_GUIDE (5 min)
4. Skim DETAILED_ANALYSIS (5 min) - optional

### Path 3: Complete (38 minutes)
1. Read SUMMARY (10 min)
2. Read DETAILED_ANALYSIS (15 min)
3. Read VISUAL_COMPARISON (8 min)
4. Read IMPLEMENTATION_GUIDE (5 min)

---

## Why These Docs Exist

The issue involves understanding:
- How Vite compiles environment variables
- How SSR (Server-Side Rendering) works in React Router 7
- How Docker passes environment variables
- The difference between build-time and runtime injection
- Why the current implementation works for API_BASE_URL but not PostHog

This requires explaining multiple layers of the system, so comprehensive documentation was created.

---

## Next Steps

1. Choose your learning path above
2. Start reading
3. Implement the changes
4. Test thoroughly
5. Deploy with confidence!

---

## Questions?

Check the FAQ sections in each document. Common questions answered:
- Why does API_BASE_URL work but PostHog doesn't?
- Why not just rebuild Docker images for each environment?
- Will this break anything?
- Do I need to rebuild after changing `.env.docker`?

---

## Summary

| Aspect | Detail |
|--------|--------|
| **Problem** | PostHog env vars hardcoded at build time |
| **Root Cause** | Missing runtime injection pattern |
| **Solution** | Apply API_BASE_URL pattern to PostHog |
| **Effort** | 15 minutes, 3 code changes |
| **Risk** | Minimal (non-breaking, proven pattern) |
| **Benefit** | Single Docker image for all environments |
| **Status** | Ready to implement |

---

**Start reading:** `ENV_VARS_ANALYSIS_SUMMARY.md`

