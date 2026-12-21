import { MeicFeedbackAPIError } from './errors'
import {
  apiDelete,
  apiGet,
  apiPost,
  apiPostVoid,
  apiPut,
  refreshSessionOnce
} from './utils'

export interface LoginRequest {
  email: string
  password: string
}

export interface LoginResponse {
  user: {
    id: number
    email: string
    username: string
    role: string
    superuser: boolean
    referralCode: string
  }
}

export interface ForgotPasswordRequest {
  email: string
}

export interface ResetPasswordRequest {
  token: string
  password: string
  confirmPassword: string
}

export interface CreateAccountRequest {
  token: string
  username: string
  password: string
  confirmPassword: string
}

export interface InviteUserRequest {
  email: string
}

export interface User {
  id: number
  email: string
  username: string
  role: string
  superuser: boolean
  createdAt: string
  updatedAt: string
}

/**
 * Whether the account passes the API's superuser gate (`requireSuperuser`):
 * either the `super_admin` role or the legacy `superuser` flag.
 */
export function isSuperuser(
  user: Pick<User, 'role' | 'superuser'> | null | undefined
): boolean {
  return !!user && (user.role === 'super_admin' || user.superuser === true)
}

export interface RequestMagicLinkRequest {
  email: string
  enablePolling?: boolean
  requestId?: string
  referralCode?: string
}

// OTP Authentication Types
export interface RequestOtpRequest {
  email: string
  referralCode?: string
}

export interface VerifyOtpRequest {
  email: string
  otp: string
}

export interface VerifyOtpResponse {
  user: {
    id: number
    email: string
    username: string
    role: string
    referralCode: string
  }
  /** True when this sign-in created the account, rather than logging into one. */
  isNewUser?: boolean
}

export interface VerifyOtpErrorResponse {
  error: string
  attemptsRemaining?: number
}

export interface UseMagicLinkRequest {
  token: string
}

export interface ProfileResponse {
  user: {
    id: number
    email: string
    username: string
    role: string
    referralCode: string | null
    instagramHandle: string | null
  }
}

export interface UserStatsResponse {
  stats: {
    totalPoints: number
    feedbackCount: number
    feedbackPoints: number
    referralCount: number
    referralPoints: number
    bonusPoints: number
    /** Points that count for perks: the last two semesters. */
    perkPoints: number
  }
}

export type RaffleBand = 'top1' | 'top5' | 'top10' | 'top25' | 'top50'

export interface GiveawayDashboardResponse {
  giveaway: {
    /** Giveaway-scoped points = raffle entries. */
    entries: number
    breakdown: {
      feedbackPoints: number
      referralPoints: number
      bonusPoints: number
    }
    /** Successful referrals within the giveaway window. */
    referralCount: number
    raffle: {
      /** Set only when the user sits in a top band — meant to be celebrated. */
      topBand: RaffleBand | null
      /** Nearest reachable rung above the user, or null. */
      nextGoal: { band: RaffleBand; entriesNeeded: number } | null
    }
    ambassador: {
      state: 'leading' | 'tied' | 'contender' | 'far'
      /**
       * Referrals needed to move into sole first place and take the prize (set
       * on 'tied' and 'contender'). Always >= 1: matching the leader loses the
       * timing tie-break, so the user must go strictly ahead.
       */
      referralsToWin?: number
      /** How far ahead of the runner-up the user is (leading only). */
      leadOverNext?: number
      /** Invited friends who signed up but haven't submitted feedback yet. */
      pendingReferrals: number
      /** Points the user would unlock by activating all pending referrals. */
      potentialPoints: number
    }
    boosts: {
      perfectFeedback: {
        current: number
        threshold: number
        bonus: number
      }
    }
  }
}

export interface UserFeedback {
  id: number
  courseId: number
  courseName: string
  courseCode: string
  schoolYear: number | null
  rating: number
  workloadRating: number | null
  comment: string | null
  points: number | null
  approvedAt: string | null
  createdAt: string
  updatedAt: string
  analysis: {
    hasTeaching: boolean
    hasAssessment: boolean
    hasMaterials: boolean
    hasTips: boolean
    wordCount: number
  } | null
}

export interface UserFeedbackResponse {
  feedback: UserFeedback[]
}

/**
 * Login with email and password
 */
export async function login(data: LoginRequest): Promise<LoginResponse> {
  return apiPost<LoginResponse>('/auth/login', data)
}

/**
 * Logout current user
 */
export async function logout(): Promise<void> {
  return apiPostVoid('/auth/logout')
}

/**
 * Refresh authentication token
 */
export async function refreshToken(): Promise<LoginResponse> {
  // Shares the in-flight refresh with `fetchWithRefresh` (see
  // `refreshSessionOnce`), and never tries to refresh a failed refresh.
  const result = await refreshSessionOnce()
  if (!result.ok) {
    throw new MeicFeedbackAPIError(result.body?.error ?? 'Refresh failed', {
      status: result.status,
      requestId: result.body?.requestId
    })
  }
  return result.body as LoginResponse
}

/**
 * Request password reset
 */
export async function forgotPassword(
  data: ForgotPasswordRequest
): Promise<{ message: string }> {
  return apiPost<{ message: string }>('/auth/forgot-password', data, {
    requiresAuth: false
  })
}

/**
 * Reset password with token
 */
export async function resetPassword(
  data: ResetPasswordRequest
): Promise<{ message: string }> {
  return apiPost<{ message: string }>('/auth/reset-password', data, {
    requiresAuth: false
  })
}

/**
 * Create account with invitation token
 */
export async function createAccount(
  data: CreateAccountRequest
): Promise<LoginResponse> {
  return apiPost<LoginResponse>('/auth/create-account', data)
}

/**
 * Invite a new user (superuser only)
 */
export async function inviteUser(
  data: InviteUserRequest
): Promise<{ message: string }> {
  return apiPost<{ message: string }>('/auth/invite', data)
}

/**
 * Request magic link for email
 *
 * @deprecated Use requestOtp instead. Magic links are being replaced by OTP authentication.
 */
export async function requestMagicLink(
  data: RequestMagicLinkRequest
): Promise<{ message: string; requestId?: string }> {
  return apiPost<{ message: string; requestId?: string }>(
    '/auth/magic-links',
    data,
    {
      requiresAuth: false
    }
  )
}

/**
 * Verify magic link token and create session
 *
 * @deprecated Magic links are being replaced by OTP authentication.
 */
export async function useMagicLink(
  data: UseMagicLinkRequest
): Promise<LoginResponse> {
  return apiPost<LoginResponse>('/auth/magic-links/use', data)
}

export interface VerifyMagicLinkByRequestIdRequest {
  requestId: string
}

export interface VerifyMagicLinkResponse {
  status?: 'pending'
  user?: {
    id: number
    email: string
    username: string
    role: string
    referralCode: string
  }
}

/**
 * Verify magic link by request ID (polling-based verification)
 *
 * @deprecated Magic links are being replaced by OTP authentication.
 */
export async function verifyMagicLinkByRequestId(
  data: VerifyMagicLinkByRequestIdRequest
): Promise<VerifyMagicLinkResponse> {
  return apiPost<VerifyMagicLinkResponse>('/auth/magic-links/verify', data)
}

// ============================================
// OTP Authentication Functions
// ============================================

/**
 * Request OTP code for email
 */
export async function requestOtp(
  data: RequestOtpRequest
): Promise<{ message: string }> {
  return apiPost<{ message: string }>('/auth/otp/request', data, {
    requiresAuth: false
  })
}

/**
 * Verify OTP code and create session
 */
export async function verifyOtp(
  data: VerifyOtpRequest
): Promise<VerifyOtpResponse> {
  return apiPost<VerifyOtpResponse>('/auth/otp/verify', data, {
    requiresAuth: true
  })
}

/** A row of the admin users list: the account plus what it has done */
export interface AdminUserListItem extends User {
  feedbackCount: number
  chatCount: number
  referralCount: number
}

/**
 * Get all users with activity counts (superuser only)
 */
export async function getUsers(): Promise<AdminUserListItem[]> {
  return apiGet<AdminUserListItem[]>('/admin/users')
}

/**
 * Get current user profile
 */
export async function getProfile(): Promise<ProfileResponse> {
  return apiGet<ProfileResponse>('/profile')
}

/**
 * Delete current user account (GDPR-compliant)
 * Permanently deletes account by anonymizing personal data while preserving feedback
 */
export async function deleteAccount(): Promise<{ message: string }> {
  return apiDelete<{ message: string }>('/profile')
}

/**
 * Get current user statistics (points, referrals, feedback count)
 */
export async function getUserStats(): Promise<UserStatsResponse> {
  return apiGet<UserStatsResponse>('/profile/stats')
}

/**
 * Get the current user's giveaway dashboard (entries, raffle standing,
 * ambassador race, boost CTAs). All comparisons are gated server-side.
 */
export async function getGiveawayDashboard(): Promise<GiveawayDashboardResponse> {
  return apiGet<GiveawayDashboardResponse>('/profile/giveaway')
}

/**
 * Get current user's feedback
 */
export async function getUserFeedback(): Promise<UserFeedbackResponse> {
  const result = apiGet<UserFeedbackResponse>('/profile/feedback')
  return result
}

/**
 * Set or update the current user's Instagram handle.
 * Awards a one-time bonus the first time a handle is linked.
 */
export async function setInstagramHandle(
  handle: string
): Promise<ProfileResponse> {
  return apiPut<ProfileResponse>('/profile/instagram', { handle })
}

/**
 * Remove the current user's Instagram handle (and the linking bonus).
 */
export async function deleteInstagramHandle(): Promise<{ message: string }> {
  return apiDelete<{ message: string }>('/profile/instagram')
}
