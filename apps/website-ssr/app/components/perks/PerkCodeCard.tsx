import {
  API_BASE_URL,
  claimImagePath,
  refreshSessionOnce,
  type PerkCodeCard as PerkCodeCardData
} from '@uni-feedback/api-client'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle
} from '@uni-feedback/ui'
import { formatPerkCode } from '@uni-feedback/utils'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { QRCode } from 'react-qr-code'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { useLang } from '~/hooks'
import { analytics, captureError, type PerkSurface } from '~/utils/analytics'
import { getPerksPromotionPath } from '~/utils/i18n-routes'
import { localizeLongText, localizeShortCopy } from '~/utils/perksContent'
import { LocalizedText } from '../common/LocalizedText'
import { codeStatus } from './codeStatus'

/**
 * The student's code (U8, D40, D47, D50), full screen on phones because it's
 * what they hold up at the counter: the promotion, the QR (the bare code, our
 * codes only: nobody scans a partner's own), the code with Copy or the
 * partner's image, uses left, how to use it, the partner's link, and the
 * "don't share" line. Opened by "Usar" and "Ver código", and from the profile.
 */
export function PerkCodeCard({
  card,
  surface,
  onClose
}: {
  /** Null: closed */
  card: PerkCodeCardData | null
  surface: PerkSurface
  onClose: () => void
}) {
  return (
    <Dialog open={card !== null} onOpenChange={(open) => !open && onClose()}>
      {card && <CodeCardContent card={card} surface={surface} />}
    </Dialog>
  )
}

function CodeCardContent({
  card,
  surface
}: {
  card: PerkCodeCardData
  surface: PerkSurface
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()
  const { partner } = card
  const promotion = localizeShortCopy(lang, card.promotion)
  const isOurs = promotion.codeSource === 'ours'
  const ids = { promotionId: promotion.id, partnerSlug: partner.slug }

  const shownRef = useRef(false)
  useEffect(() => {
    if (shownRef.current) return
    shownRef.current = true
    analytics.perks.codeShown({
      promotionId: promotion.id,
      partnerSlug: partner.slug,
      surface
    })
  }, [promotion.id, partner.slug, surface])

  useScreenAwake()

  const usedUp = codeStatus(card) === 'used_up'
  const totalUses =
    card.usesLeft === null ? null : card.usesLeft + card.redemptionCount

  return (
    <DialogContent className="max-sm:inset-0 max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0">
      <div className="pr-8">
        <DialogDescription>{partner.name}</DialogDescription>
        <DialogTitle
          lang={promotion.copyLang}
          className="mt-1 text-xl leading-snug"
        >
          {promotion.title}
        </DialogTitle>
      </div>

      {promotion.lifecycle === 'ended' ? (
        <p className="font-medium">{t('promotion.ended_body')}</p>
      ) : (
        usedUp && <p className="font-medium">{t('promotion.used_up_body')}</p>
      )}

      {isOurs && card.code && !usedUp && (
        // White in both themes: scanners need dark on light, with a margin
        <div className="mx-auto w-full max-w-60 rounded-xl bg-white p-4">
          <QRCode
            value={card.code}
            className="h-auto w-full"
            role="img"
            aria-label={t('code.qr_label')}
          />
        </div>
      )}
      {card.code && (
        <CodeText code={isOurs ? formatPerkCode(card.code) : card.code} />
      )}
      {card.hasImage && (
        <CodeImage claimId={card.claimId} partnerName={partner.name} />
      )}

      {isOurs && !usedUp && totalUses !== null && totalUses > 1 && (
        <p className="text-center text-muted-foreground">
          {t('promotion.uses_left', { left: card.usesLeft, total: totalUses })}
        </p>
      )}

      <section>
        <h3 className="mb-1 font-semibold">{t('promotion.how_to_redeem')}</h3>
        <LocalizedText
          text={localizeLongText(
            lang,
            promotion.howToRedeem,
            promotion.howToRedeemEn
          )}
        />
      </section>

      {card.actionUrl && (
        <Button asChild variant="outline" size="lg" className="w-full">
          <a
            href={card.actionUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => analytics.perks.actionClicked({ ...ids, surface })}
          >
            {card.actionUrl.startsWith('https://wa.me/')
              ? t('code.action_whatsapp')
              : t('code.action_site', { partner: partner.name })}
            <ExternalLink aria-hidden="true" />
          </a>
        </Button>
      )}

      <p className="text-sm text-muted-foreground">{t('code.personal')}</p>

      {surface === 'profile_codes' && (
        // Its rules and where: the page this card opens from otherwise
        <Link
          to={getPerksPromotionPath(lang, partner.slug, promotion.id)}
          className="text-sm font-medium text-primaryBlue underline-offset-4 hover:underline"
        >
          {t('code.see_promotion')}
        </Link>
      )}
    </DialogContent>
  )
}

/** The code in large type (a clerk reads it across the counter), with Copy. */
function CodeText({ code }: { code: string }) {
  const { t } = useTranslation('perks')
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // No clipboard (plain HTTP, denied): the code is selectable
      toast.error(t('code.copy_failed'))
    }
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <p className="max-w-full select-all break-all text-center font-mono text-3xl font-bold tracking-wider text-foreground">
        {code}
      </p>
      <Button type="button" variant="outline" onClick={copy}>
        {copied ? (
          <Check aria-hidden="true" className="text-success" />
        ) : (
          <Copy aria-hidden="true" />
        )}
        <span aria-live="polite">
          {copied ? t('code.copied') : t('code.copy')}
        </span>
      </Button>
    </div>
  )
}

/**
 * A partner's image (Cinema City's voucher), through the API that checks the
 * claim. An `<img>` can't refresh an expired session like the api-client does,
 * so the first failure refreshes it and tries again.
 */
function CodeImage({
  claimId,
  partnerName
}: {
  claimId: number
  partnerName: string
}) {
  const { t } = useTranslation('perks')
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)

  const onError = async () => {
    if (attempt === 0) {
      const refreshed = await refreshSessionOnce().catch(() => null)
      if (refreshed?.ok) {
        setAttempt(1)
        return
      }
    }
    setFailed(true)
    captureError(new Error('Perk code image failed to load'), { claimId })
  }

  if (failed) {
    return (
      <div className="space-y-3 text-center">
        <p>{t('code.image_failed')}</p>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setFailed(false)
            setAttempt(0)
          }}
        >
          {t('code.retry')}
        </Button>
      </div>
    )
  }
  return (
    <img
      key={attempt}
      src={`${API_BASE_URL}${claimImagePath(claimId)}`}
      alt={t('code.image_alt', { partner: partnerName })}
      onError={onError}
      className="mx-auto max-h-[60dvh] rounded-lg"
    />
  )
}

/** Keep the phone from dimming while the code is up, where supported. */
function useScreenAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined
    let closed = false
    navigator.wakeLock
      ?.request('screen')
      .then((acquired) => {
        if (closed) void acquired.release()
        else lock = acquired
      })
      // Refused (low battery, hidden tab): the card works without it
      .catch(() => {})
    return () => {
      closed = true
      void lock?.release()
    }
  }, [])
}
