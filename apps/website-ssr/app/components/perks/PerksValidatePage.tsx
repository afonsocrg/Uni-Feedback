import type { PerkLastUse } from '@uni-feedback/api-client'
import { Button, Input } from '@uni-feedback/ui'
import { formatPerkCode, normalizePerkCode } from '@uni-feedback/utils'
import {
  Camera,
  CircleCheck,
  CircleHelp,
  CircleX,
  TicketPercent
} from 'lucide-react'
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { useTranslation } from 'react-i18next'
import { useLang } from '~/hooks'
import type { Lang } from '~/i18n/config'
import { analytics, type PerkScannerFailure } from '~/utils/analytics'
import { isLisbonToday } from '~/utils/perks'
import { PerkScanner } from './PerkScanner'
import { usePerkValidation, type ValidationState } from './usePerkValidation'

/**
 * `/vantagens/validar#<secret>` (D35, D62): a partner's staff scan or type a
 * student's code, see what it gives, and confirm the use. The link is the
 * page: nothing is stored, and the secret is never checked on its own, so a
 * bad link looks like a good one until a code answers "inválido" (S3).
 */
export function PerksValidatePage() {
  const { t } = useTranslation('perks')
  const secret = useLinkSecret()

  const openedRef = useRef(false)
  useEffect(() => {
    if (secret === undefined || openedRef.current) return
    openedRef.current = true
    analytics.perks.validationOpened({ hasLink: secret !== null })
  }, [secret])

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-4 py-8">
      <header>
        <p className="text-sm font-medium text-muted-foreground">
          Uni Feedback
        </p>
        <h1 className="text-2xl font-bold">{t('validate.heading')}</h1>
      </header>
      {secret === null && <p>{t('validate.no_link')}</p>}
      {/* Keyed: another partner's link opened in this tab starts afresh */}
      {secret && <Validator key={secret} secret={secret} />}
    </main>
  )
}

/** The part after the #: undefined on the server, null when there is none. */
function useLinkSecret(): string | null | undefined {
  return useSyncExternalStore<string | null | undefined>(
    (onChange) => {
      window.addEventListener('hashchange', onChange)
      return () => window.removeEventListener('hashchange', onChange)
    },
    () => window.location.hash.slice(1).trim() || null,
    () => undefined
  )
}

function Validator({ secret }: { secret: string }) {
  const { t } = useTranslation('perks')
  const { state, check, confirm, reset } = usePerkValidation(secret)
  const [scanning, setScanning] = useState(false)
  const [scanFailure, setScanFailure] = useState<PerkScannerFailure | null>(
    null
  )

  if (state.step !== 'ready' && state.step !== 'checking') {
    return (
      <Outcome
        state={state}
        onConfirm={confirm}
        onCheckAgain={() => check(state.code, state.method)}
        // `scanning` is kept, so whoever scanned goes back to the camera
        onDone={reset}
      />
    )
  }

  const checking = state.step === 'checking'
  const error = state.step === 'ready' ? state.error : undefined
  return (
    <>
      <p className="text-muted-foreground">{t('validate.intro')}</p>

      {error && (
        <p role="alert" className="font-medium text-destructive">
          {error === 'rate_limited'
            ? t('validate.rate_limited')
            : t('validate.check_failed')}
        </p>
      )}

      {scanning && !checking && !error ? (
        <PerkScanner
          onCode={(code) => check(code, 'scan')}
          onFailed={(reason) => {
            setScanning(false)
            setScanFailure(reason)
          }}
          onStop={() => setScanning(false)}
        />
      ) : (
        <div className="space-y-3">
          <Button
            type="button"
            className="h-14 w-full text-base"
            disabled={checking}
            onClick={() => {
              setScanFailure(null)
              setScanning(true)
              if (error) reset()
            }}
          >
            <Camera aria-hidden="true" className="size-5" />
            {t('validate.scan')}
          </Button>
          {scanFailure && (
            <p role="alert">{t(`validate.scan_failed.${scanFailure}`)}</p>
          )}
        </div>
      )}

      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        {t('validate.or')}
        <span className="h-px flex-1 bg-border" />
      </div>

      <CodeForm
        checking={checking}
        onCode={(code) => {
          // Typing instead of scanning: don't go back to the camera after
          setScanning(false)
          void check(code, 'manual')
        }}
      />

      <p className="mt-auto text-sm text-muted-foreground">
        {t('validate.home_screen')}
      </p>
    </>
  )
}

function CodeForm({
  checking,
  onCode
}: {
  checking: boolean
  onCode: (code: string) => void
}) {
  const { t } = useTranslation('perks')
  const [value, setValue] = useState('')
  const [malformed, setMalformed] = useState(false)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (checking) return
    const code = normalizePerkCode(value)
    setMalformed(!code)
    if (code) onCode(code)
  }

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <label htmlFor="perk-code" className="block font-medium">
        {t('validate.code_label')}
      </label>
      <Input
        id="perk-code"
        value={value}
        onChange={(event) => {
          setValue(event.target.value.toUpperCase())
          setMalformed(false)
        }}
        placeholder="7K3-P2M"
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
        aria-invalid={malformed}
        aria-describedby={malformed ? 'perk-code-error' : undefined}
        className="h-14 text-center font-mono text-2xl tracking-wider placeholder:opacity-50 md:text-2xl"
      />
      {malformed && (
        <p id="perk-code-error" role="alert" className="text-destructive">
          {t('validate.code_malformed')}
        </p>
      )}
      <Button
        type="submit"
        variant="outline"
        className="h-14 w-full text-base"
        disabled={checking || value.trim() === ''}
      >
        {checking ? t('validate.checking') : t('validate.check')}
      </Button>
    </form>
  )
}

/** The answer for a code, in place of the scanner and the field. */
function Outcome({
  state,
  onConfirm,
  onCheckAgain,
  onDone
}: {
  state: Exclude<ValidationState, { step: 'ready' | 'checking' }>
  onConfirm: () => void
  onCheckAgain: () => void
  onDone: () => void
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()
  const code = formatPerkCode(state.code)
  const next = (
    <Button type="button" className="h-14 w-full text-base" onClick={onDone}>
      {t('validate.next')}
    </Button>
  )
  const lastUse = (use: PerkLastUse) => {
    const { isToday, date, time } = momentParts(use.at, lang)
    return {
      when: isToday
        ? t('validate.when_today', { time })
        : t('validate.when_date', { date, time }),
      where: use.where
    }
  }

  if (state.step === 'unsure') {
    return (
      <>
        <Card tone="unsure" title={t('validate.confirm_failed')} code={code}>
          <p>{t('validate.confirm_failed_body')}</p>
        </Card>
        <Button
          type="button"
          className="h-14 w-full text-base"
          onClick={onCheckAgain}
        >
          {t('validate.check_again')}
        </Button>
      </>
    )
  }

  const { answer } = state
  if (answer.result !== 'valid') {
    return (
      <>
        <Card tone="bad" title={t(`validate.${answer.result}`)} code={code}>
          {answer.result === 'used_up' ? (
            <p>{t('validate.used_up_when', lastUse(answer.lastUse))}</p>
          ) : (
            <p>{t(`validate.${answer.result}_body`)}</p>
          )}
        </Card>
        {next}
      </>
    )
  }

  const confirmed = state.step === 'confirmed'
  const confirming = state.step === 'confirming'
  const { title, useNumber: number, usesPerStudent: total } = answer
  return (
    <>
      <Card
        tone={confirmed ? 'confirmed' : 'valid'}
        title={confirmed ? t('validate.confirmed') : t('validate.valid')}
        code={code}
      >
        {/* The title is the partner's own, in Portuguese */}
        <p lang="pt" className="text-xl font-semibold text-foreground">
          {title}
        </p>
        {total === null ? (
          <p>{t('validate.use_number', { number })}</p>
        ) : (
          total > 1 && <p>{t('validate.use_of', { number, total })}</p>
        )}
        {!confirmed && answer.lastUse && (
          <p>{t('validate.last_use', lastUse(answer.lastUse))}</p>
        )}
      </Card>
      {confirmed ? (
        next
      ) : (
        <div className="space-y-3">
          {state.step === 'checked' && state.rateLimited && (
            <p role="alert" className="font-medium text-destructive">
              {t('validate.rate_limited')}
            </p>
          )}
          <Button
            type="button"
            className="h-14 w-full text-base"
            disabled={confirming}
            onClick={onConfirm}
          >
            {confirming ? t('validate.confirming') : t('validate.confirm')}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-12 w-full text-base"
            disabled={confirming}
            onClick={onDone}
          >
            {t('validate.cancel')}
          </Button>
          <p className="text-sm text-muted-foreground">
            {t('validate.confirm_note')}
          </p>
        </div>
      )}
    </>
  )
}

/** When a use happened, in Lisbon: "19 de dezembro", "14:32". */
function momentParts(iso: string, lang: Lang) {
  const at = new Date(iso)
  const locale = lang === 'pt' ? 'pt-PT' : 'en-GB'
  const timeZone = 'Europe/Lisbon'
  return {
    isToday: isLisbonToday(at),
    date: at.toLocaleDateString(locale, {
      timeZone,
      day: 'numeric',
      month: 'long'
    }),
    time: at.toLocaleTimeString(locale, {
      timeZone,
      hour: '2-digit',
      minute: '2-digit'
    })
  }
}

// Green and a tick only once confirmed: a valid code that looks done is a code
// nobody presses Confirmar on
const TONES = {
  valid: {
    icon: TicketPercent,
    iconClass: 'text-primaryBlue',
    card: 'bg-card'
  },
  confirmed: {
    icon: CircleCheck,
    iconClass: 'text-success',
    card: 'border-tint-green-border bg-tint-green'
  },
  bad: { icon: CircleX, iconClass: 'text-destructive', card: 'bg-card' },
  unsure: {
    icon: CircleHelp,
    iconClass: 'text-muted-foreground',
    card: 'bg-card'
  }
}

function Card({
  tone,
  title,
  code,
  children
}: {
  tone: keyof typeof TONES
  title: string
  code: string
  children: ReactNode
}) {
  const { icon: Icon, iconClass, card } = TONES[tone]
  return (
    <section
      role="status"
      className={`space-y-2 rounded-xl border p-6 text-center text-muted-foreground ${card}`}
    >
      <Icon aria-hidden="true" className={`mx-auto size-14 ${iconClass}`} />
      <h2 className="text-2xl font-bold text-foreground">{title}</h2>
      {children}
      <p className="font-mono tracking-wider">{code}</p>
    </section>
  )
}
