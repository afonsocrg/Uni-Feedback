import type { CaptureResult, PostHogConfig } from 'posthog-js'
import { getLocalePath } from './i18n-routes'

/**
 * The partner's validation page, `/vantagens/validar#<secret>` (perks D35,
 * D62). The secret after the # lets anyone confirm students' codes, so nothing
 * on this page may send it anywhere but our API, in a POST body.
 */

/** True for the validation page in either language. */
export function isPartnerValidationPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '')
  return (
    path === getLocalePath('perks-validate', 'pt') ||
    path === getLocalePath('perks-validate', 'en')
  )
}

/** Cuts everything from the # in every string of an event, however nested. */
function withoutFragments(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(/(https?:\/\/[^\s#]*)#\S*/g, '$1')
  }
  if (Array.isArray(value)) return value.map(withoutFragments)
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        withoutFragments(inner)
      ])
    )
  }
  return value
}

/**
 * PostHog on the validation page: only the events we send ourselves, with URLs
 * cut at the #. Everything that reads the page or the URL on its own is off.
 * In memory, because PostHog otherwise stores the first URL it saw and sends it
 * later, from other pages, and flags off because that request carries it too.
 */
export const VALIDATION_POSTHOG_CONFIG: Partial<PostHogConfig> = {
  persistence: 'memory',
  autocapture: false,
  rageclick: false,
  capture_pageview: false,
  capture_pageleave: false,
  capture_heatmaps: false,
  capture_dead_clicks: false,
  capture_performance: false,
  disable_session_recording: true,
  disable_surveys: true,
  disable_product_tours: true,
  disable_conversations: true,
  disable_external_dependency_loading: true,
  advanced_disable_flags: true,
  before_send: (event) => withoutFragments(event) as CaptureResult | null
}
