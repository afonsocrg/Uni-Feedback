/**
 * Which SSR responses Cloudflare may keep at the edge.
 *
 * Public pages (HTML and their `.data` loader responses) are the same for
 * every logged-out visitor, so the edge can answer them without a server
 * render: `s-maxage` for Cloudflare, `max-age=0` so browsers always ask it.
 * Everything that can differ per person stays `private, no-store`:
 * - any request carrying the auth cookie (course pages show "you voted",
 *   "your feedback"; the SSR reads `uni-feedback-auth-access`);
 * - any response that sets a cookie;
 * - non-200 responses (errors, redirects, 404s);
 * - personal or app surfaces: login, chat, profile, points, the feedback
 *   forms, unsubscribe, the design playground.
 *
 * The theme cookie does not split the cache: the server paints light, and
 * THEME_INIT_SCRIPT applies the saved theme before the first paint.
 *
 * Deploys purge the whole zone (ops/deploy/purge-cloudflare-cache.sh); data
 * loaded to prod between deploys shows up within `s-maxage`.
 */

export const PUBLIC_CACHE_CONTROL =
  'public, max-age=0, s-maxage=600, stale-while-revalidate=3600'
export const PRIVATE_CACHE_CONTROL = 'private, no-store'

const AUTH_COOKIE = /(?:^|;\s*)uni-feedback-auth-/

/** First path segments (PT and EN, after any `/en`) that are never cached. */
const PRIVATE_FIRST_SEGMENTS = new Set([
  'login',
  'chat',
  'design',
  'feedback', // feedback/novo, feedback/new, feedback/:id/editar|edit
  'perfil',
  'profile',
  'pontos',
  'points',
  'cancelar-subscricao',
  'unsubscribe'
])

export interface EdgeCacheInput {
  method: string
  /** Request path, without the query string. */
  path: string
  cookie: string | undefined
  status: number
  /** The response already has a Cache-Control header of its own. */
  hasCacheControl: boolean
  setsCookie: boolean
}

/** The Cache-Control to send, or null to leave the response's own. */
export function edgeCacheControl(input: EdgeCacheInput): string | null {
  if (input.hasCacheControl) return null
  if (input.method !== 'GET' && input.method !== 'HEAD') {
    return PRIVATE_CACHE_CONTROL
  }
  if (input.status !== 200 || input.setsCookie) return PRIVATE_CACHE_CONTROL
  if (input.cookie && AUTH_COOKIE.test(input.cookie)) {
    return PRIVATE_CACHE_CONTROL
  }
  return isPublicPath(input.path) ? PUBLIC_CACHE_CONTROL : PRIVATE_CACHE_CONTROL
}

export function isPublicPath(path: string): boolean {
  const segments = path
    .replace(/\.data$/, '')
    .split('/')
    .filter(Boolean)
  if (segments[0] === 'en') segments.shift()
  if (segments.length === 0) return true // home
  if (PRIVATE_FIRST_SEGMENTS.has(segments[0])) return false
  // The course feedback form: cadeiras/:id/feedback, courses/:id/feedback
  if (
    (segments[0] === 'cadeiras' || segments[0] === 'courses') &&
    segments[2] === 'feedback'
  ) {
    return false
  }
  return true
}
