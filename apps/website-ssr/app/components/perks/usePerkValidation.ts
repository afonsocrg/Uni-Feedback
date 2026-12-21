import {
  checkPerkCode,
  confirmPerkCode,
  MeicFeedbackAPIError,
  type PerkCodeAnswer
} from '@uni-feedback/api-client'
import { useState } from 'react'
import {
  analytics,
  captureError,
  type PerkValidationMethod
} from '~/utils/analytics'

type ValidAnswer = Extract<PerkCodeAnswer, { result: 'valid' }>

/** A code being validated: which one, and how it was entered. */
interface Entry {
  code: string
  method: PerkValidationMethod
}

export type ValidationState =
  /** Waiting for a code; `error` is why the last check didn't go through. */
  | { step: 'ready'; error?: 'rate_limited' | 'error' }
  | ({ step: 'checking' } & Entry)
  /** `rateLimited`: Confirmar was refused for too many attempts; nothing saved. */
  | ({ step: 'checked'; answer: PerkCodeAnswer; rateLimited?: boolean } & Entry)
  | ({ step: 'confirming'; answer: ValidAnswer } & Entry)
  | ({ step: 'confirmed'; answer: ValidAnswer } & Entry)
  /** The confirm call failed: the use may or may not be recorded. */
  | ({ step: 'unsure' } & Entry)

function isRateLimited(error: unknown): boolean {
  return error instanceof MeicFeedbackAPIError && error.status === 429
}

/**
 * Check, then confirm (perks D35, D38). A confirm that fails on the way is not
 * offered again as it is: with several uses left, a second press could record a
 * second one. The page asks for a new check, which shows the last use.
 */
export function usePerkValidation(secret: string) {
  const [state, setState] = useState<ValidationState>({ step: 'ready' })

  const check = async (code: string, method: PerkValidationMethod) => {
    setState({ step: 'checking', code, method })
    try {
      const answer = await checkPerkCode(secret, code)
      analytics.perks.validationChecked({ result: answer.result, method })
      setState({ step: 'checked', code, method, answer })
    } catch (error) {
      const reason = isRateLimited(error) ? 'rate_limited' : 'error'
      analytics.perks.validationFailed({ step: 'check', reason, method })
      if (reason === 'error') captureError(error)
      setState({ step: 'ready', error: reason })
    }
  }

  const confirm = async () => {
    if (state.step !== 'checked' || state.answer.result !== 'valid') return
    const { code, method, answer: checked } = state
    setState({ step: 'confirming', code, method, answer: checked })
    try {
      const answer = await confirmPerkCode(secret, code)
      if (answer.recorded && answer.result === 'valid') {
        analytics.perks.validationConfirmed({ method })
        setState({ step: 'confirmed', code, method, answer })
        return
      }
      // Changed since the check (another store was first): show the new answer
      analytics.perks.validationFailed({
        step: 'confirm',
        reason: 'refused',
        method
      })
      setState({ step: 'checked', code, method, answer })
    } catch (error) {
      const reason = isRateLimited(error) ? 'rate_limited' : 'error'
      analytics.perks.validationFailed({ step: 'confirm', reason, method })
      if (reason === 'rate_limited') {
        const answer = checked
        setState({ step: 'checked', code, method, answer, rateLimited: true })
        return
      }
      captureError(error)
      setState({ step: 'unsure', code, method })
    }
  }

  const reset = () => setState({ step: 'ready' })

  return { state, check, confirm, reset }
}
