import type { CaptureResult } from 'posthog-js'

interface ExceptionEntry {
  value?: string
  mechanism?: { handled?: boolean }
  stacktrace?: { frames?: Array<{ filename?: string }> }
}

/** Every bundle we ship is served from here, so our own errors have a frame in it. */
const OWN_BUNDLE_PATH = '/assets/'

/** Errors with no stack that are known to come from outside our code. */
const NOISE_WITHOUT_STACK = [
  // The browser hides the details of errors in cross-origin scripts, and ours
  // are all same-origin
  /^Script error\.?$/,
  // Injected by a link scanner (Outlook SafeLinks and similar)
  /Object Not Found Matching Id:\d+/
]

/**
 * PostHog `before_send` hook: drops exceptions thrown by code that isn't ours
 * (browser extensions, wallets, in-app browsers), so a new error in PostHog is
 * worth looking at. Errors we report with `captureError` always go through, and
 * so does a stackless error we don't recognise.
 */
export function dropForeignExceptions(
  event: CaptureResult | null
): CaptureResult | null {
  if (event?.event !== '$exception') return event

  const list = event.properties?.$exception_list as ExceptionEntry[] | undefined
  if (!list?.length || list.some((e) => e.mechanism?.handled)) return event

  const frames = list.flatMap((e) => e.stacktrace?.frames ?? [])
  if (frames.length > 0) {
    const isOurs = frames.some((f) => f.filename?.includes(OWN_BUNDLE_PATH))
    return isOurs ? event : null
  }

  const isKnownNoise = list.some((e) =>
    NOISE_WITHOUT_STACK.some((pattern) => pattern.test(e.value ?? ''))
  )
  return isKnownNoise ? null : event
}
