---
description: API routing conventions and organization for the uni-feedback backend. Use when creating new API endpoints or refactoring existing routes.
user-invocable: false
---

# API Routing Conventions

This skill documents how API routes are organized in the uni-feedback project and provides rules for determining where new routes should be placed.

## Route Organization Structure

### Main Router (`apps/api/src/routes/router.ts`)

The main router contains most public and resource-specific routes. It handles:
- Health checks
- Faculty routes (`/faculties/*`)
- Degree routes (`/degrees/*`)
- Course routes (`/courses/*`)
- Feedback routes (`/feedback/*`)

### Nested Routers

Three nested routers handle specific domains:

1. **Auth Router** (`/auth/*`) - `apps/api/src/routes/auth/router.ts`
2. **Admin Router** (`/admin/*`) - `apps/api/src/routes/admin/router.ts`
3. **Email Router** (`/email/*`) - `apps/api/src/routes/email/router.ts`

## Route Placement Rules

### When to use `/auth/*`

**Only use `/auth/*` for:**
- Authentication operations: login, logout, refresh tokens
- Password management: forgot password, reset password, OTP
- Account creation and deletion
- User profile data: profile, stats, user's feedback history, personalized recommendations

**Rationale:** `/auth` is for authentication operations and authenticated user context. This follows industry-standard conventions (GitHub, OAuth providers).

**Examples:**
- ✅ `POST /auth/login`
- ✅ `POST /auth/logout`
- ✅ `GET /auth/profile`
- ✅ `GET /auth/profile/stats`
- ✅ `GET /auth/profile/feedback`
- ✅ `GET /auth/profile/feedback-recommendations`

### When NOT to use `/auth/*`

**Do NOT use `/auth/*` for:**
- Resource operations that happen to require authentication
- Actions on specific resources (courses, feedback, etc.)

**Important principle:** Routes requiring authentication don't automatically go under `/auth`. Most authenticated operations belong under their resource namespace.

**Exception:** Personalized data derived from user history (like recommendations, stats) goes under `/auth/profile/*` because it's about the user's context, not about the resource itself.

**Examples:**
- ❌ `/feedback/recommendations` (personalized to user, not general feedback)
- ✅ `/auth/profile/feedback-recommendations` (correct - it's personalized user data)
- ❌ `/auth/courses/:id/feedback` (course feedback, not user profile)
- ✅ `/courses/:id/feedback` (correct - it's about courses)
- ❌ `/auth/feedback/:id/helpful` (helpful votes, not user profile)
- ✅ `/feedback/:id/helpful` (correct - it's about feedback actions)

### Resource-Specific Routes

**Use resource paths for operations on that resource:**

- **Courses:** `/courses/*`
  - `GET /courses/search` - Search courses (public)
  - `POST /courses/:id/feedback` - Submit feedback (authenticated)

- **Feedback:** `/feedback/*`
  - `POST /feedback/categorize-preview` - Categorize feedback preview
  - `GET /feedback/:id/edit` - Get feedback for editing (authenticated)
  - `PUT /feedback/:id` - Update feedback (authenticated)
  - `DELETE /feedback/:id` - Delete feedback (authenticated)
  - `POST /feedback/:id/helpful` - Vote helpful (authenticated)
  - `DELETE /feedback/:id/helpful` - Remove helpful vote (authenticated)
  - `POST /feedback/:id/report` - Report feedback (authenticated)

- **Degrees:** `/degrees/*`
- **Faculties:** `/faculties/*`
  - `GET /faculties/:facultyId/degree-options` - Degree dropdown options (public)

**Dropdown endpoints** return only what the dropdown shows (id, name, acronym), never
counts or joins to courses or feedback, and send a `Cache-Control`. A public endpoint
gives its data to anyone, so don't add fields no screen reads. Counts and averages come
from `course_stats` / `degree_stats`, never from a live count over feedback.

### Admin Routes

**Use `/admin/*` for:**
- Administrative operations
- Superuser-only endpoints
- Content moderation

### Email Routes

**Use `/email/*` for:**
- Email-related operations
- Unsubscribe flows
- Email preferences

## File Structure

### Adding a New Route Handler

1. **Create the route handler file:**
   ```
   apps/api/src/routes/<domain>/<routeName>.ts
   ```

2. **Export from the domain index:**
   ```typescript
   // apps/api/src/routes/<domain>/index.ts
   export { RouteHandlerClass } from './<routeName>'
   ```

3. **Register in the appropriate router:**
   ```typescript
   // Main router for public/resource routes
   import { RouteHandlerClass } from './<domain>'
   router.get('/path', RouteHandlerClass)

   // Or in nested router for /auth, /admin, /email
   router.get('/sub-path', RouteHandlerClass)
   ```

### Example 1: Adding a Resource Route (Public/General)

Suppose you want to add an endpoint to get trending feedback.

**Step 1:** Create `apps/api/src/routes/feedback/getTrendingFeedback.ts`
```typescript
import { OpenAPIRoute } from 'chanfana'
import { IRequest } from 'itty-router'
import { z } from 'zod'

export class GetTrendingFeedback extends OpenAPIRoute {
  schema = {
    tags: ['Feedback'],
    summary: 'Get trending feedback',
    // ... schema definition
  }

  async handle(request: IRequest, env: any, context: any) {
    // Implementation
  }
}
```

**Step 2:** Export from `apps/api/src/routes/feedback/index.ts`
```typescript
export { GetTrendingFeedback } from './getTrendingFeedback'
```

**Step 3:** Register in `apps/api/src/routes/router.ts`
```typescript
import { GetTrendingFeedback } from './feedback'
// ...
router.get('/feedback/trending', GetTrendingFeedback)
```

### Example 2: Adding a User Profile Route (Personalized Data)

Suppose you want to add an endpoint to get user's achievements.

**Step 1:** Create `apps/api/src/routes/auth/achievements.ts`
```typescript
import { authenticateUser } from '@middleware'
import { OpenAPIRoute } from 'chanfana'
import { IRequest } from 'itty-router'
import { z } from 'zod'

export class GetUserAchievements extends OpenAPIRoute {
  schema = {
    tags: ['Auth'],
    summary: 'Get user achievements',
    description: 'Returns personalized achievements based on user activity',
    // ... schema definition
  }

  async handle(request: IRequest, env: any, context: any) {
    // Authenticate user
    const authCheck = await authenticateUser(request, env, context)
    if (authCheck) return authCheck

    const userId = context.user.id
    // ... get user achievements
  }
}
```

**Step 2:** Import and register in `apps/api/src/routes/auth/router.ts`
```typescript
import { GetUserAchievements } from './achievements'
// ...
router.get('/profile/achievements', GetUserAchievements)
```

Note: Auth routes don't need an index.ts export - they're imported directly in the auth router.

## Decision Tree for New Routes

When adding a new route, ask:

1. **Is it an authentication operation (login, logout, etc.)?**
   - YES → `/auth/*`
   - NO → Continue

2. **Is it personalized user data derived from their history (stats, recommendations)?**
   - YES → `/auth/profile/*`
   - NO → Continue

3. **Is it an admin/superuser-only operation?**
   - YES → `/admin/*`
   - NO → Continue

4. **Is it email-related?**
   - YES → `/email/*`
   - NO → Continue

5. **Which resource does it primarily operate on?**
   - Courses → `/courses/*`
   - Feedback → `/feedback/*`
   - Degrees → `/degrees/*`
   - Faculties → `/faculties/*`
   - Other → Create new resource path or use main router

**Key distinction:**
- `/auth/profile/*` = personalized views of user data (your stats, your recommendations)
- `/<resource>/*` = operations on resources (even if authenticated)

## Authentication in Non-Auth Routes

Routes outside `/auth/*` can still require authentication. Use the `authenticateUser` middleware:

```typescript
import { authenticateUser } from '@middleware'

async handle(request: IRequest, env: any, context: any) {
  // Authenticate user
  const authCheck = await authenticateUser(request, env, context)
  if (authCheck) return authCheck

  const userId = context.user.id
  // ... rest of implementation
}
```

## OpenAPI Tags

Use tags that match the route's location:

- `/auth/*` routes → `tags: ['Auth']`
- `/feedback/*` routes → `tags: ['Feedback']`
- `/courses/*` routes → `tags: ['Courses']`
- `/admin/*` routes → `tags: ['Admin']`

**Important:** Tag by route location, not by authentication requirement. A `/feedback/*` route that requires authentication still gets `tags: ['Feedback']`, not `['Auth', 'Feedback']`.

## Summary

- **`/auth/*`** = authentication operations + user profile context
- **`/<resource>/*`** = operations on that resource (even if authenticated)
- Routes are grouped by **what they operate on**, not by **who can access them**
- Authentication is orthogonal to routing structure
