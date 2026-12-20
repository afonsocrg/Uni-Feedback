import type { perks } from '@uni-feedback/db'
import { formatPerkCode } from '@uni-feedback/utils'
import { formatLisbonDateTime } from './perkEmails'
import { sendToTelegram } from './telegram'

/**
 * Afonso's Telegram messages about perks: a new claim, a confirmed use, and a
 * partner email that failed. Plain text (no Markdown): emails and labels can
 * hold underscores, which break Telegram's Markdown.
 *
 * Callers wrap these in `notifySafely`: a notification never fails or slows
 * down a claim or a redemption beyond its own await.
 */

/** Run a notification; any error (lookup, build, send) is logged and dropped. */
export async function notifySafely(
  label: string,
  notify: () => Promise<unknown>
): Promise<void> {
  try {
    await notify()
  } catch (error) {
    console.error(`[perks] telegram_failed ${label}`, error)
  }
}

function usesLine(useNumber: number, usesPerStudent: number | null): string {
  return usesPerStudent === null
    ? `${useNumber} (no limit)`
    : `${useNumber} of ${usesPerStudent}`
}

export async function sendPerkClaimNotification(
  env: Env,
  notice: perks.ClaimNotice,
  perkPoints: number
) {
  const cap =
    notice.maxClaims === null
      ? `${notice.claimCount} claims (no cap)`
      : `${notice.claimCount} of ${notice.maxClaims} claims`
  const message = `🎟️ PERK CLAIMED

🏪 ${notice.partnerName} (${notice.partnerSlug})
🏷️ ${notice.promotionTitle} (promotion ${notice.promotionId}, ${notice.codeSource})
👤 Student ${notice.studentId}: ${notice.studentEmail} (${perkPoints} perk points)
📊 ${cap}
🕒 ${formatLisbonDateTime(notice.claimedAt)}`
  return sendToTelegram(env, message, { parseMode: null })
}

export async function sendPerkRedemptionNotification(
  env: Env,
  notice: perks.RedemptionNotice
) {
  const email = notice.notifyEmail
    ? `📧 Partner email to ${notice.notifyEmail}`
    : '📧 No partner email (no notify_email)'
  const message = `✅ PERK REDEEMED

🏪 ${notice.partnerName} (${notice.partnerSlug}), confirmed by ${notice.redeemerLabel}
🏷️ ${notice.promotionTitle}
🔑 ${formatPerkCode(notice.code)}, use ${usesLine(notice.useNumber, notice.usesPerStudent)}
👤 Student ${notice.studentId}: ${notice.studentEmail}
🕒 ${formatLisbonDateTime(notice.redeemedAt)}
${email}`
  return sendToTelegram(env, message, { parseMode: null })
}

export async function sendPerkEmailFailedNotification(
  env: Env,
  notice: perks.RedemptionNotice,
  error: unknown
) {
  const reason = error instanceof Error ? error.message : String(error)
  const message = `⚠️ PERK EMAIL FAILED

The partner email for a confirmed use was not sent. The use still counts.

🏪 ${notice.partnerName} (${notice.partnerSlug}) → ${notice.notifyEmail}
🏷️ ${notice.promotionTitle}
🔑 ${formatPerkCode(notice.code)} (redemption ${notice.redemptionId})
❌ ${reason}`
  return sendToTelegram(env, message, { parseMode: null })
}
