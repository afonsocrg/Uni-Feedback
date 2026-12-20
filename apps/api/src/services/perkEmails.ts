import type { perks } from '@uni-feedback/db'
import { formatPerkCode } from '@uni-feedback/utils'
import { textToHtml, wrapHtmlEmail, type EmailTemplate } from './emailService'

/**
 * Perks emails to partners. Copy in European Portuguese, to the business as
 * "vocês" (company/voice.md, "Writing to businesses"); no em dashes.
 */

/** "20/12/2026 às 15:42", Lisbon time. */
export function formatLisbonDateTime(at: Date): string {
  const parts = new Intl.DateTimeFormat('pt-PT', {
    timeZone: 'Europe/Lisbon',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(at)
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ''
  return `${get('day')}/${get('month')}/${get('year')} às ${get('hour')}:${get('minute')}`
}

/** One email per confirmed use (D34, temporary). */
export function perkRedemptionEmail(
  notice: perks.RedemptionNotice
): EmailTemplate {
  const code = formatPerkCode(notice.code)
  const text = `Olá,

Foi confirmado um uso de um código Uni Feedback:

Promoção: ${notice.promotionTitle}
Código: ${code}
Quando: ${formatLisbonDateTime(notice.redeemedAt)}
Confirmado por: ${notice.redeemerLabel}

Não precisam de fazer nada. Este email serve só para terem registo de cada uso. Se não reconhecerem este uso, respondam a este email.

Afonso
Uni Feedback`
  return {
    subject: `Uni Feedback: código ${code} usado (${notice.promotionTitle})`,
    text,
    html: wrapHtmlEmail(textToHtml(text))
  }
}
