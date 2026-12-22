import '~/i18n/types'
import './app.css'

import Clarity from '@microsoft/clarity'
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import { QueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import posthog from 'posthog-js'
import React, { useEffect } from 'react'
import { I18nextProvider } from 'react-i18next'
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  type ShouldRevalidateFunctionArgs,
  useLoaderData,
  useLocation,
  useMatches,
  useRouteLoaderData
} from 'react-router'
import { Toaster } from 'sonner'
import { NotFound } from '~/components'
import { useSmoothHashLinks } from '~/hooks/useSmoothHashLinks'
import type { Lang } from '~/i18n/config'
import { getI18n } from '~/i18n/config'
import { perksEntryPointsOn } from '~/lib/perks.server'
import { AuthProvider } from '~/providers/AuthProvider'
import { AuthRefreshProvider } from '~/providers/AuthRefreshProvider'
import { ThemeProvider } from '~/providers/ThemeProvider'
import { userPreferences } from '~/utils'
import { captureError, flushPendingAnalytics } from '~/utils/analytics'
import { dropForeignExceptions } from '~/utils/exceptionNoise'
import {
  getThemeFromCookie,
  type ResolvedTheme,
  THEME_INIT_SCRIPT
} from '~/utils/theme'

import { detectLang, getEquivalentPath } from '~/utils/i18n-routes'
import { recordPathname } from '~/utils/navigationHistory'
import {
  isPartnerValidationPath,
  VALIDATION_POSTHOG_CONFIG
} from '~/utils/partnerValidation'
import { getRequestOrigin } from '~/utils/request'
import type { Route } from './+types/root'
import { LandingLayout } from './components/landing'

// Fallback theme for when loader data is unavailable (e.g. during error
// rendering).
let _ssrTheme: ResolvedTheme = 'light'

// Bump when the favicon files in public/ change, so browsers drop their cached
// copy. Keep it in sync with the `?v=` in public/site.webmanifest.
const FAVICON_VERSION = '20261101'

export const links: Route.LinksFunction = () => [
  {
    rel: 'icon',
    type: 'image/png',
    href: `/favicon-96x96.png?v=${FAVICON_VERSION}`,
    sizes: '96x96'
  },
  {
    rel: 'icon',
    type: 'image/svg+xml',
    href: `/favicon.svg?v=${FAVICON_VERSION}`
  },
  { rel: 'shortcut icon', href: `/favicon.ico?v=${FAVICON_VERSION}` },
  {
    rel: 'apple-touch-icon',
    sizes: '180x180',
    href: `/apple-touch-icon.png?v=${FAVICON_VERSION}`
  },
  { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
  {
    rel: 'preconnect',
    href: 'https://fonts.gstatic.com',
    crossOrigin: 'anonymous'
  },
  {
    rel: 'stylesheet',
    href: 'https://fonts.googleapis.com/css2?family=Inter:ital,opsz,wght@0,14..32,100..900;1,14..32,100..900&display=swap'
  }
]

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url)
  const lang = detectLang(url.pathname)
  const theme = getThemeFromCookie(request.headers.get('cookie'))
  _ssrTheme = theme
  // Whether to advertise the chat. See `useShowChatEntryPoints`.
  //
  // Named for what it does rather than after the API's `CHAT_ENABLED`, because
  // they are different decisions and are meant to be able to disagree: the API
  // flag stops answers being generated, this one stops us pointing at the
  // feature. Sharing a name implied they had to match, which made the ordinary
  // incident case (bounce the API, leave the site alone) look like a mistake.
  //
  // Read from this server's own environment rather than asked of the API. An
  // earlier version fetched it so there would be one source of truth, which put
  // an HTTP call on the critical path of every page render to decide whether to
  // draw a link: a slow API became a slow homepage, and what it bought was
  // cosmetic, since switching the API off already gives students the resting
  // screen on its own.
  const showChatEntryPoints = process.env.SHOW_CHAT_ENTRY_POINTS === 'true'
  // Whether to link to the perks pages. See `useShowPerksEntryPoints`.
  const showPerksEntryPoints = perksEntryPointsOn()
  return {
    lang,
    theme,
    showChatEntryPoints,
    showPerksEntryPoints,
    origin: getRequestOrigin(request)
  }
}

// The root loader reads only the path (language), the theme cookie and env.
// A change of `?query` alone (the faculty hub's degree-type chips) can't change
// any of it, and refetching it made each chip tap wait for the server, so the
// table moved after the 500 ms input window and counted as a layout shift.
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate
}: ShouldRevalidateFunctionArgs) {
  if (!formMethod && currentUrl.pathname === nextUrl.pathname) return false
  return defaultShouldRevalidate
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      refetchOnMount: false,
      refetchOnReconnect: false,
      gcTime: 1000 * 60 * 60 * 24
    }
  }
})

const persister =
  typeof window !== 'undefined'
    ? createAsyncStoragePersister({
        storage: window.localStorage
      })
    : undefined

function HreflangLinks() {
  // Addressed by route id, like the theme below: <Layout> also wraps the error
  // path, and there a bare useLoaderData() resolves to the *errored* leaf route
  // rather than to root, so it returns undefined. A 404 thrown by a child
  // loader used to crash on that undefined here and surface as a 500.
  // Root's own loader still ran, so the links survive on error pages too; the
  // guard only trips if root itself failed, and then there's no origin to use.
  const rootData = useRouteLoaderData('root') as { origin?: string } | undefined
  const { pathname: currentPath } = useLocation()
  // A page shown in another context than its own may name its canonical URL:
  // a joint degree under a partner faculty is canonical to its primary
  // faculty's URL (loader field `canonicalPath`, skill `joint-degrees`). The
  // hreflang pair then points at the canonical page's language versions too.
  // This is the general mechanism: ANY route loader returning a string field
  // `canonicalPath` (a path starting with "/") overrides canonical and
  // hreflang, the deepest match winning. Don't use that name for anything else.
  const matches = useMatches()
  const canonicalPath = matches
    .map(
      (m) => (m.data as { canonicalPath?: unknown } | undefined)?.canonicalPath
    )
    .filter((p): p is string => typeof p === 'string' && p.startsWith('/'))
    .at(-1)
  const pathname = canonicalPath ?? currentPath
  const origin = rootData?.origin
  if (!origin) return null
  const lang = detectLang(pathname)
  const ptPath = lang === 'pt' ? pathname : getEquivalentPath(pathname, 'en')
  const enPath = lang === 'en' ? pathname : getEquivalentPath(pathname, 'pt')
  // Each language version is canonical to itself (the hreflang pair ties them
  // together). Built from the pathname alone, so query-string variants and the
  // www host collapse onto one URL.
  return (
    <>
      <link rel="canonical" href={`${origin}${pathname}`} />
      <link rel="alternate" hrefLang="pt" href={`${origin}${ptPath}`} />
      <link rel="alternate" hrefLang="en" href={`${origin}${enPath}`} />
      <link rel="alternate" hrefLang="x-default" href={`${origin}${ptPath}`} />
    </>
  )
}

export function Layout({ children }: { children: React.ReactNode }) {
  // Root loader data is available on both server and client navigations, so the
  // <html> class stays consistent across renders (no strip-on-navigate). Falls
  // back to the module var when loader data is absent (error rendering).
  const rootData = useRouteLoaderData('root') as
    | { theme?: ResolvedTheme }
    | undefined
  const theme = rootData?.theme ?? _ssrTheme
  // From the URL, not shared state: concurrent SSR requests can't leak into it.
  const { pathname } = useLocation()
  const lang = detectLang(pathname)
  const isPartnerValidation = isPartnerValidationPath(pathname)

  const envScript =
    typeof process !== 'undefined'
      ? `window.ENV = ${JSON.stringify({
          API_BASE_URL:
            process.env.VITE_API_BASE_URL || 'http://localhost:3001',
          POSTHOG_KEY: process.env.VITE_PUBLIC_POSTHOG_KEY || '',
          POSTHOG_HOST: process.env.VITE_PUBLIC_POSTHOG_HOST || '',
          CLARITY_PROJECT_ID: process.env.VITE_PUBLIC_CLARITY_PROJECT_ID || ''
        })};`
      : ''

  return (
    <html
      lang={lang}
      className={theme === 'dark' ? 'dark' : undefined}
      style={{ colorScheme: theme }}
      suppressHydrationWarning
    >
      <head>
        {/* Applies the saved theme before first paint — must stay first. */}
        <script
          dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
          suppressHydrationWarning
        />
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
        {/* The partner's validation page has neither: added to a home screen,
            a manifest or a canonical URL could replace its link and lose the
            secret after the # (perks D62). */}
        {!isPartnerValidation && (
          <>
            <link
              rel="manifest"
              href={`/site.webmanifest?v=${FAVICON_VERSION}`}
            />
            <HreflangLinks />
          </>
        )}
        {envScript && (
          <script
            dangerouslySetInnerHTML={{ __html: envScript }}
            suppressHydrationWarning
          />
        )}
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  )
}

export default function App() {
  const { lang, theme } = useLoaderData<typeof loader>()
  const { pathname } = useLocation()
  useSmoothHashLinks()

  // Where each arrival came from, for events like `chat_opened{referrerPage}`
  useEffect(() => {
    recordPathname(pathname)
  }, [pathname])

  useEffect(() => {
    userPreferences.initialize()

    // Sync lang attribute on client-side navigation (AppProviders swaps the
    // i18n instance itself)
    document.documentElement.lang = lang
  }, [lang])

  useEffect(() => {
    if (typeof window !== 'undefined' && !import.meta.env.DEV) {
      const windowEnv = (
        window as typeof window & { ENV?: Record<string, string> }
      ).ENV
      const posthogKey =
        windowEnv?.POSTHOG_KEY || import.meta.env.VITE_PUBLIC_POSTHOG_KEY
      const posthogHost =
        windowEnv?.POSTHOG_HOST || import.meta.env.VITE_PUBLIC_POSTHOG_HOST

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
          // Must be the string 'history_change', not `true`. `true` is the
          // legacy "once per document load" behaviour, and since every
          // in-app link is a React Router <Link>, that made client-side
          // navigations invisible: ~98% of windows emitted exactly one
          // pageview, so sessions looked like they all bounced.
          capture_pageview: 'history_change',
          capture_pageleave: true,
          // Uncaught errors and unhandled promise rejections, as `$exception`
          // events in PostHog error tracking. Render errors never reach
          // window.onerror (React Router catches them), so ErrorBoundary
          // reports those itself.
          capture_exceptions: true,
          before_send: dropForeignExceptions,
          defaults: '2025-05-24',
          // Events fired before init (every mount event on a full page load)
          loaded: flushPendingAnalytics,
          // Last, so it wins: its URL holds a partner's secret
          ...(isPartnerValidationPath(window.location.pathname) &&
            VALIDATION_POSTHOG_CONFIG)
        })
        console.log('[PostHog] Successfully initialized')
      } catch (error) {
        console.error('[PostHog] Failed to initialize:', error)
      }
    } else if (import.meta.env.DEV) {
      console.log('[PostHog] Disabled in development mode')
    }
  }, [])

  useEffect(() => {
    // Clarity records the screen and the URL: never on the partner's page
    if (isPartnerValidationPath(window.location.pathname)) return
    if (typeof window !== 'undefined' && !import.meta.env.DEV) {
      const windowEnv = (
        window as typeof window & { ENV?: Record<string, string> }
      ).ENV
      const clarityProjectId =
        windowEnv?.CLARITY_PROJECT_ID ||
        import.meta.env.VITE_PUBLIC_CLARITY_PROJECT_ID

      if (
        !clarityProjectId ||
        clarityProjectId === 'your_clarity_project_id_here'
      ) {
        console.warn(
          '[Clarity] Clarity Project ID is not configured. Session recording will not be tracked. ' +
            'Set VITE_PUBLIC_CLARITY_PROJECT_ID in your .env file.'
        )
        return
      }

      try {
        Clarity.init(clarityProjectId)
        console.log('[Clarity] Successfully initialized')
      } catch (error) {
        console.error('[Clarity] Failed to initialize:', error)
      }
    } else if (import.meta.env.DEV) {
      console.log('[Clarity] Disabled in development mode')
    }
  }, [])

  return (
    <AppProviders lang={lang} theme={theme}>
      <Toaster
        position="top-right"
        richColors
        closeButton
        // Sonner puts the close button top-left; move it to top-right
        style={
          {
            '--toast-close-button-start': 'unset',
            '--toast-close-button-end': '0',
            '--toast-close-button-transform': 'translate(35%, -35%)'
          } as React.CSSProperties
        }
      />
      <Outlet />
      {import.meta.env.DEV && (
        <React.Suspense fallback={null}>
          <ReactQueryDevtools initialIsOpen={false} />
        </React.Suspense>
      )}
    </AppProviders>
  )
}

/**
 * Everything a page needs around it. Shared with the ErrorBoundary so the 404
 * page (which renders the full header) has the same context as any other page.
 */
function AppProviders({
  lang,
  theme,
  children
}: {
  lang: Lang
  theme: ResolvedTheme
  children: React.ReactNode
}) {
  return (
    <ThemeProvider initialResolved={theme}>
      <I18nextProvider i18n={getI18n(lang)}>
        <AuthProvider>
          <AuthRefreshProvider>
            <PersistQueryClientProvider
              client={queryClient}
              persistOptions={{ persister: persister! }}
            >
              {children}
            </PersistQueryClientProvider>
          </AuthRefreshProvider>
        </AuthProvider>
      </I18nextProvider>
    </ThemeProvider>
  )
}

const ReactQueryDevtools = import.meta.env.DEV
  ? React.lazy(() =>
      import('@tanstack/react-query-devtools').then((m) => ({
        default: m.ReactQueryDevtools
      }))
    )
  : () => null

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const rootData = useRouteLoaderData('root') as
    | { theme?: ResolvedTheme }
    | undefined
  const { pathname } = useLocation()

  // A 404 is a page that doesn't exist, not a bug. Anything else that lands
  // here (a render or loader error, a 5xx) PostHog would otherwise never see.
  useEffect(() => {
    if (isRouteErrorResponse(error) && error.status < 500) return
    captureError(error, { source: 'error_boundary', path: pathname })
  }, [error, pathname])

  let message = 'Oops!'
  let details = 'An unexpected error occurred.'
  let stack: string | undefined

  if (isRouteErrorResponse(error)) {
    if (error.status === 404 || error.status === 400) {
      return (
        <AppProviders
          lang={detectLang(pathname)}
          theme={rootData?.theme ?? _ssrTheme}
        >
          <LandingLayout>
            <NotFound />
          </LandingLayout>
        </AppProviders>
      )
    }
    message = 'Error'
    details = error.statusText || details
  } else if (import.meta.env.DEV && error && error instanceof Error) {
    details = error.message
    stack = error.stack
  }

  return (
    <main className="pt-16 p-4 container mx-auto">
      <h1>{message}</h1>
      <p>{details}</p>
      {stack && (
        <pre className="w-full p-4 overflow-x-auto">
          <code>{stack}</code>
        </pre>
      )}
    </main>
  )
}
