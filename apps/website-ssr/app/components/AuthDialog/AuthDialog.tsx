import { zodResolver } from '@hookform/resolvers/zod'
import { MeicFeedbackAPIError } from '@uni-feedback/api-client'
import { Dialog, DialogContent } from '@uni-feedback/ui'
import { type ReactNode, useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import type { AuthUser } from '~/context/AuthContext'
import { useOtpAuth } from '~/hooks'
import { analytics } from '~/utils/analytics'
import { STORAGE_KEYS, VERIFICATION_CONFIG } from '~/utils/constants'
import { ErrorStage } from './ErrorStage'
import type { EmailFormData } from './InputStage'
import { InputStage } from './InputStage'
import { OtpInputStage } from './OtpInputStage'
import { SuccessStage } from './SuccessStage'

export type ModalState =
  | { stage: 'input'; isSubmitting: boolean }
  | {
      stage: 'otp_input'
      email: string
    }
  | { stage: 'success'; user: AuthUser }
  | { stage: 'error'; error: string }

export interface AuthDialogProps {
  open: boolean
  onSuccess: (user: AuthUser) => void
  onError?: (error: string) => void
  onClose?: () => void
  /** If provided, only emails with these domain suffixes will be accepted */
  allowedEmailSuffixes?: string[]
  /** Name of the university/faculty for display purposes */
  universityName?: string
  /** Custom title for the input stage */
  title?: string
  /** Custom description for the input stage */
  description?: ReactNode
  /** Custom title for the success stage */
  successTitle?: string
  /** Custom description for the success stage */
  successDescription?: string
  /**
   * The second door, for someone with no university email.
   *
   * Optional, so surfaces that have nowhere to send those people simply do not
   * offer it. Where it is passed, it appears on the input stage before they type
   * and replaces "try again" as the primary action when the API refuses the
   * address, because at that point trying again is not something they can do.
   */
  /**
   * Where this sign-in was asked for ('chat', 'feedback_submission', ...).
   *
   * Carried on every auth event so conversion can be measured per surface. It
   * used to be hardcoded to 'feedback_submission' on the dialog-shown event,
   * which meant any other caller was silently misattributed.
   */
  trigger?: string
  /** The course this sign-in is for, carried on the unsupported-domain event */
  courseId?: number
  noUniversityEmail?: {
    label: string
    onClick: () => void
    /**
     * Shown in place of the generic "use an email ending with ..." line when the
     * typed domain is not one we can verify.
     *
     * Decided locally rather than from the API response: the check is a string
     * comparison the client can already do, and doing it here means the person
     * is told before an email is sent rather than after a failed round trip.
     */
    explanation: string
  }
}

const emailSchema = z.object({
  email: z.string().email('Please enter a valid email address')
})

export function AuthDialog({
  open,
  onSuccess,
  onError,
  onClose,
  allowedEmailSuffixes,
  universityName,
  title,
  description,
  successTitle,
  successDescription,
  trigger = 'feedback_submission',
  courseId,
  noUniversityEmail
}: AuthDialogProps) {
  const [modalState, setModalState] = useState<ModalState>({
    stage: 'input',
    isSubmitting: false
  })

  const { t } = useTranslation('feedback')
  const { requestOtp } = useOtpAuth()

  const form = useForm<EmailFormData>({
    resolver: zodResolver(emailSchema),
    defaultValues: {
      email: ''
    }
  })

  // Reset modal state when closed, or load saved email when opened
  useEffect(() => {
    if (!open) {
      setModalState({ stage: 'input', isSubmitting: false })
      form.reset()
    } else {
      // Track auth dialog shown
      analytics.auth.dialogShown({ trigger })

      // Load saved email from localStorage when modal opens
      const savedEmail = localStorage.getItem(STORAGE_KEYS.LAST_LOGIN_EMAIL)
      if (savedEmail) {
        form.setValue('email', savedEmail)
      }
    }
  }, [open, form, trigger])

  const handleEmailSubmit = async (values: EmailFormData) => {
    setModalState({ stage: 'input', isSubmitting: true })

    // Track email entered
    const emailDomain = values.email.split('@')[1]
    analytics.auth.emailEntered({ emailDomain, trigger })

    try {
      const result = await requestOtp({ email: values.email })

      if (result.success || result.retryAfterSeconds) {
        // Track OTP requested successfully
        analytics.auth.otpRequested({ trigger })

        // Save email to localStorage for next time
        localStorage.setItem(STORAGE_KEYS.LAST_LOGIN_EMAIL, values.email)
        // Transition to OTP input (component will handle cooldown internally)
        setModalState({
          stage: 'otp_input',
          email: values.email
        })
      } else {
        // Track auth failure
        analytics.auth.failed({
          step: 'otp_request',
          errorType: 'api_error',
          trigger
        })

        setModalState({
          stage: 'error',
          error: result.error || t('auth.toast_send_failed')
        })
      }
    } catch (error) {
      console.error('OTP request error:', error)

      let errorMessage =
        'Something went wrong. Please contact afonso@uni-feedback.com'

      if (error instanceof MeicFeedbackAPIError) {
        errorMessage = error.message
      }

      // Track auth failure
      analytics.auth.failed({
        step: 'otp_request',
        errorType: 'network',
        trigger
      })

      setModalState({ stage: 'error', error: errorMessage })
    }
  }

  const handleOtpSuccess = (user: AuthUser, isNewUser?: boolean) => {
    // Track successful authentication
    analytics.auth.completed({ authMethod: 'otp', trigger, isNewUser })

    setModalState({ stage: 'success', user })
    setTimeout(() => {
      onSuccess(user)
    }, VERIFICATION_CONFIG.SUCCESS_DISPLAY_MS)
  }

  const handleTryAgain = () => {
    setModalState({ stage: 'input', isSubmitting: false })
  }

  const handleChangeEmail = () => {
    setModalState({ stage: 'input', isSubmitting: false })
  }

  // Determine if modal should be closable.
  //
  // 'success' is deliberately NOT closable: it is a 2s confirmation that ends
  // by calling `onSuccess`, so dismissing it fires the caller's `onClose` for a
  // sign-in that actually worked. On the chat that meant a completed login was
  // recorded as `chat_login_wall_abandoned`, counting the same person as both a
  // conversion and a drop-off.
  const canClose = modalState.stage === 'input' || modalState.stage === 'error'

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen || !canClose) return
    analytics.auth.dialogClosed({ trigger, stage: modalState.stage })
    onClose?.()
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-md"
        onInteractOutside={(e) => {
          if (!canClose) e.preventDefault()
        }}
        onEscapeKeyDown={(e) => {
          if (!canClose) e.preventDefault()
        }}
      >
        {modalState.stage === 'input' && (
          <InputStage
            form={form}
            modalState={modalState}
            onSubmit={handleEmailSubmit}
            allowedEmailSuffixes={allowedEmailSuffixes}
            universityName={universityName}
            title={title}
            description={description}
            noUniversityEmail={noUniversityEmail}
            trigger={trigger}
            courseId={courseId}
          />
        )}

        {modalState.stage === 'otp_input' && (
          <OtpInputStage
            email={modalState.email}
            onSuccess={handleOtpSuccess}
            onChangeEmail={handleChangeEmail}
            trigger={trigger}
          />
        )}

        {modalState.stage === 'success' && (
          <SuccessStage title={successTitle} description={successDescription} />
        )}

        {modalState.stage === 'error' && (
          <ErrorStage
            error={modalState.error}
            onTryAgain={handleTryAgain}
            onCancel={onError ? () => onError(modalState.error) : undefined}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
