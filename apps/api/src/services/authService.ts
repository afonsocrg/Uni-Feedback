import {
  MAGIC_LINK_CONFIG,
  OTP_CONFIG,
  RATE_LIMIT_CONFIG,
  REFRESH_TOKEN_GRACE_MS,
  sessionLifetimeMs,
  TOKEN_EXPIRATION_MS
} from '@config/auth'
import { InternalServerError } from '@routes/utils/errorHandling'
import { PointService } from '@services/pointService'
import { database } from '@uni-feedback/db'
import {
  chatAccessRequests,
  chatMessageFeedback,
  chats,
  emailPreferences,
  feedbackFull,
  magicLinkRateLimits,
  magicLinkTokens,
  otpRateLimits,
  otpTokens,
  passwordResetTokens,
  pointRegistry,
  sessions,
  userCreationTokens,
  users,
  type MagicLinkToken,
  type NewUser,
  type OtpToken,
  type PasswordResetToken,
  type Session,
  type User,
  type UserCreationToken
} from '@uni-feedback/db/schema'
import {
  generateSecureToken,
  hashPassword,
  hashToken,
  verifyHash
} from '@utils/auth'
import {
  findUserByReferralCode,
  generateUniqueReferralCode
} from '@utils/referral'
import { randomBytes } from 'crypto'
import {
  and,
  eq,
  gt,
  isNotNull,
  isNull,
  lt,
  min,
  notIlike,
  or,
  sql
} from 'drizzle-orm'
import { sendNewSignupNotification } from './telegram'

export class AuthService {
  private env: Env

  constructor(env: Env) {
    this.env = env
  }

  /**
   * Create a new user (admin or student) with referral tracking
   * @param userData User data (email, username, role, etc.)
   * @param options Optional password and referral code
   * @returns Created user
   */
  async createUser(
    userData: Omit<
      NewUser,
      | 'id'
      | 'createdAt'
      | 'updatedAt'
      | 'passwordHash'
      | 'referralCode'
      | 'referredByUserId'
    >,
    options?: { password?: string; referralCode?: string; role?: string }
  ): Promise<User> {
    // Generate unique referral code for new user
    const newUserReferralCode = await generateUniqueReferralCode()

    // Lookup referrer if referral code was provided
    let referredByUserId: number | null = null
    if (options?.referralCode) {
      const referrer = await findUserByReferralCode(options.referralCode)
      if (referrer) {
        referredByUserId = referrer.id
      }
      // Invalid referral codes are silently ignored
    }

    // Hash password if provided
    const passwordHash = options?.password
      ? await hashPassword(options.password)
      : null

    const [user] = await database()
      .insert(users)
      .values({
        ...userData,
        passwordHash,
        referralCode: newUserReferralCode,
        referredByUserId
      })
      .returning()

    // Create email preferences for new user
    try {
      const unsubscribeToken = randomBytes(32).toString('hex')
      await database().insert(emailPreferences).values({
        userId: user.id,
        unsubscribeToken,
        subscribedReminders: true
      })
    } catch (emailPrefError) {
      console.error(
        'Failed to create email preferences for user:',
        user.id,
        emailPrefError
      )
      // Continue - user was created, email preferences can be created later
    }

    // Link any existing feedback submitted with this email to the new user account
    // This handles cases where a user submitted feedback before creating an account
    try {
      // submitFeedback blocks a second review for the same course, but it can only
      // compare against feedback that ALREADY has a userId. Anonymous feedback has
      // none, so two submissions for the same course (or an anonymous one plus a
      // logged-in one) sail past that guard and only collide here, at link time.
      // That is how the duplicates cleaned up on 2026-07-27 were created.
      //
      // So keep only the newest anonymous feedback per course, and leave the older
      // ones unlinked rather than deleting them: they stay visible and unattributed,
      // exactly as they are today, and no one gets points twice for one course.
      const linkedFeedback = await database()
        .update(feedbackFull)
        // Keep email set, so that we can know which feedbacks were submitted before login
        .set({ userId: user.id })
        .where(
          and(
            eq(
              sql<string>`lower(${feedbackFull.email})`,
              userData.email.toLowerCase()
            ),
            isNull(feedbackFull.userId),
            // Newest per course among this email's unlinked feedback...
            sql`${feedbackFull.id} IN (
              SELECT DISTINCT ON (course_id) id
              FROM feedback_full
              WHERE lower(email) = ${userData.email.toLowerCase()}
                AND user_id IS NULL
                AND deleted_at IS NULL
              ORDER BY course_id, created_at DESC, id DESC
            )`,
            // ...and only if the account does not already hold one for that course.
            sql`NOT EXISTS (
              SELECT 1 FROM feedback_full existing
              WHERE existing.user_id = ${user.id}
                AND existing.course_id = ${feedbackFull.courseId}
                AND existing.deleted_at IS NULL
            )`
          )
        )
        .returning({ id: feedbackFull.id })

      // Process each linked feedback: analyze and award points
      if (linkedFeedback.length > 0) {
        const pointService = new PointService(this.env)

        for (const fb of linkedFeedback) {
          try {
            await pointService.analyzeAndAwardPointsForFeedback(fb.id, user.id)
          } catch (feedbackPointError) {
            console.error(
              'Failed to analyze/award points for feedback:',
              fb.id,
              feedbackPointError
            )
            // Continue processing other feedback
          }
        }

        // Check and award referral points if applicable
        // (will only award if user has feedback and was referred)
        try {
          await pointService.checkAndAwardReferralPoints(user.id)
        } catch (pointError) {
          console.error(
            'Failed to award referral points for user:',
            user.id,
            pointError
          )
          // Continue - user was created, points can be fixed later
        }

        // Linked feedback may already meet the perfect-feedback threshold
        try {
          await pointService.reconcilePerfectFeedbackBonus(user.id)
        } catch (bonusError) {
          console.error(
            'Failed to reconcile perfect-feedback bonus for user:',
            user.id,
            bonusError
          )
        }
      }
    } catch (linkError) {
      console.error(
        'Failed to link existing feedback for user:',
        user.id,
        linkError
      )
      // Continue - user was created, linking can be fixed later
    }

    return user
  }

  /**
   * Find user by email
   */
  async findUserByEmail(email: string): Promise<User | null> {
    const [user] = await database()
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1)

    return user || null
  }

  /**
   * Find user by ID
   */
  async findUserById(id: number): Promise<User | null> {
    const [user] = await database()
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1)

    return user || null
  }

  /**
   * Verify user credentials
   */
  async verifyCredentials(
    email: string,
    password: string
  ): Promise<User | null> {
    const user = await this.findUserByEmail(email)
    if (!user) return null
    if (!user.passwordHash) return null

    const isValid = await verifyHash(password, user.passwordHash)
    return isValid ? user : null
  }

  /**
   * Create a new session with role-based expiry
   */
  async createSession(
    userId: number,
    userRole: 'student' | 'admin' | 'super_admin'
  ): Promise<Session & { accessToken: string; refreshToken: string }> {
    // Clean up expired sessions for this user
    await this.cleanupExpiredSessions(userId)

    const accessToken = generateSecureToken(32)
    const refreshToken = generateSecureToken(48)
    const accessTokenHash = await hashToken(accessToken)
    const refreshTokenHash = await hashToken(refreshToken)

    const now = Date.now()
    const [session] = await database()
      .insert(sessions)
      .values({
        userId,
        accessTokenHash,
        refreshTokenHash,
        accessExpiresAt: new Date(now + TOKEN_EXPIRATION_MS.ACCESS_TOKEN),
        expiresAt: new Date(now + sessionLifetimeMs(userRole))
      })
      .returning()

    return {
      ...session,
      accessToken,
      refreshToken
    }
  }

  /**
   * Find session by access token
   */
  async findSessionByAccessToken(
    accessToken: string
  ): Promise<(Session & { user: User }) | null> {
    const accessTokenHash = await hashToken(accessToken)

    const result = await database()
      .select({
        session: sessions,
        user: users
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(
        and(
          eq(sessions.accessTokenHash, accessTokenHash),
          gt(sessions.accessExpiresAt, new Date()),
          gt(sessions.expiresAt, new Date())
        )
      )
      .limit(1)

    if (result.length === 0) return null

    return {
      ...result[0].session,
      user: result[0].user
    }
  }

  /**
   * Refresh a session.
   *
   * The session's lifetime slides: every refresh pushes `expiresAt` out by the
   * role's full lifetime, so only a user who stays away that long is logged out.
   *
   * Returns:
   * - `rotated`: new tokens were issued; set them as cookies.
   * - `grace`: the token was the one rotated away less than
   *   REFRESH_TOKEN_GRACE_MS ago, by a refresh racing this one. That refresh's
   *   response carries the new cookies, so this one just confirms the session
   *   and sets nothing.
   * - `null`: unknown or expired token.
   */
  async refreshSession(refreshToken: string): Promise<
    | {
        kind: 'rotated'
        user: User
        session: Session & { accessToken: string; refreshToken: string }
      }
    | { kind: 'grace'; user: User }
    | null
  > {
    const refreshTokenHash = await hashToken(refreshToken)
    const now = new Date()

    const [match] = await database()
      .select({ session: sessions, user: users })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(
        and(
          gt(sessions.expiresAt, now),
          or(
            eq(sessions.refreshTokenHash, refreshTokenHash),
            and(
              eq(sessions.previousRefreshTokenHash, refreshTokenHash),
              gt(
                sessions.refreshRotatedAt,
                new Date(now.getTime() - REFRESH_TOKEN_GRACE_MS)
              )
            )
          )
        )
      )
      .limit(1)

    if (!match) return null
    if (match.session.refreshTokenHash !== refreshTokenHash) {
      return { kind: 'grace', user: match.user }
    }

    const newAccessToken = generateSecureToken(32)
    const newRefreshToken = generateSecureToken(48)
    const newAccessTokenHash = await hashToken(newAccessToken)
    const newRefreshTokenHash = await hashToken(newRefreshToken)

    // Guarded on the current hash so that of two refreshes racing past the
    // select above, only one rotates; the other falls back to the grace path.
    const [updatedSession] = await database()
      .update(sessions)
      .set({
        accessTokenHash: newAccessTokenHash,
        refreshTokenHash: newRefreshTokenHash,
        previousRefreshTokenHash: refreshTokenHash,
        refreshRotatedAt: now,
        accessExpiresAt: new Date(
          now.getTime() + TOKEN_EXPIRATION_MS.ACCESS_TOKEN
        ),
        expiresAt: new Date(now.getTime() + sessionLifetimeMs(match.user.role))
      })
      .where(
        and(
          eq(sessions.id, match.session.id),
          eq(sessions.refreshTokenHash, refreshTokenHash)
        )
      )
      .returning()

    if (!updatedSession) return { kind: 'grace', user: match.user }

    return {
      kind: 'rotated',
      user: match.user,
      session: {
        ...updatedSession,
        accessToken: newAccessToken,
        refreshToken: newRefreshToken
      }
    }
  }

  /**
   * Delete a session
   */
  async deleteSession(accessToken: string): Promise<void> {
    const accessTokenHash = await hashToken(accessToken)
    await database()
      .delete(sessions)
      .where(eq(sessions.accessTokenHash, accessTokenHash))
  }

  /**
   * Clean up expired sessions for a user
   */
  async cleanupExpiredSessions(userId: number): Promise<void> {
    await database()
      .delete(sessions)
      .where(
        and(eq(sessions.userId, userId), lt(sessions.expiresAt, new Date()))
      )
  }

  /**
   * Create password reset token
   */
  async createPasswordResetToken(
    userId: number
  ): Promise<PasswordResetToken & { token: string }> {
    const token = generateSecureToken(32)
    const tokenHash = await hashToken(token)
    const expiresAt = new Date(Date.now() + TOKEN_EXPIRATION_MS.PASSWORD_RESET)

    const [resetToken] = await database()
      .insert(passwordResetTokens)
      .values({
        userId,
        tokenHash,
        expiresAt
      })
      .returning()

    return {
      ...resetToken,
      token
    }
  }

  /**
   * Find valid password reset token
   */
  async findPasswordResetToken(
    token: string
  ): Promise<(PasswordResetToken & { user: User }) | null> {
    const tokenHash = await hashToken(token)

    const result = await database()
      .select({
        token: passwordResetTokens,
        user: users
      })
      .from(passwordResetTokens)
      .innerJoin(users, eq(passwordResetTokens.userId, users.id))
      .where(
        and(
          eq(passwordResetTokens.tokenHash, tokenHash),
          gt(passwordResetTokens.expiresAt, new Date()),
          isNull(passwordResetTokens.usedAt)
        )
      )
      .limit(1)

    if (result.length === 0) return null

    return {
      ...result[0].token,
      user: result[0].user
    }
  }

  /**
   * Use password reset token
   */
  async usePasswordResetToken(
    token: string,
    newPassword: string
  ): Promise<boolean> {
    const tokenData = await this.findPasswordResetToken(token)
    if (!tokenData) return false

    const passwordHash = await hashPassword(newPassword)

    // Update user password and mark token as used in a transaction
    await database().transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          passwordHash,
          updatedAt: new Date()
        })
        .where(eq(users.id, tokenData.userId))

      await tx
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(eq(passwordResetTokens.id, tokenData.id))
    })

    return true
  }

  /**
   * Create user creation token
   */
  async createUserCreationToken(
    email: string,
    createdBy: number
  ): Promise<UserCreationToken & { token: string }> {
    const token = generateSecureToken(32)
    const tokenHash = await hashToken(token)
    const expiresAt = new Date(Date.now() + TOKEN_EXPIRATION_MS.USER_CREATION)

    const [creationToken] = await database()
      .insert(userCreationTokens)
      .values({
        email,
        tokenHash,
        expiresAt,
        createdBy
      })
      .returning()

    return {
      ...creationToken,
      token
    }
  }

  /**
   * Find valid user creation token
   */
  async findUserCreationToken(
    token: string
  ): Promise<UserCreationToken | null> {
    const tokenHash = await hashToken(token)

    const [creationToken] = await database()
      .select()
      .from(userCreationTokens)
      .where(
        and(
          eq(userCreationTokens.tokenHash, tokenHash),
          gt(userCreationTokens.expiresAt, new Date()),
          isNull(userCreationTokens.usedAt)
        )
      )
      .limit(1)

    return creationToken || null
  }

  /**
   * Use user creation token (for admin invitations)
   */
  async useUserCreationToken(
    token: string,
    userData: { username: string; password: string }
  ): Promise<User | null> {
    const tokenData = await this.findUserCreationToken(token)
    if (!tokenData) return null

    // Create user and mark token as used in a transaction
    const newUser = await database().transaction(async (tx) => {
      // Create user with referral code using unified createUser method
      const user = await this.createUser(
        {
          email: tokenData.email,
          username: userData.username,
          role: 'admin' // Users created via invitation are admins
        },
        { password: userData.password }
      )

      // Mark token as used
      await tx
        .update(userCreationTokens)
        .set({ usedAt: new Date() })
        .where(eq(userCreationTokens.id, tokenData.id))

      return user
    })

    return newUser || null
  }

  /**
   * Get all users (for admin)
   */
  async getAllUsers(): Promise<User[]> {
    return await database()
      .select()
      .from(users)
      .where(notIlike(users.email, '%@deleted.local'))
      .orderBy(users.createdAt)
  }

  /**
   * Delete user and all related data
   */
  async deleteUser(userId: number): Promise<void> {
    // Foreign key constraints will handle cascading deletes
    await database().delete(users).where(eq(users.id, userId))
  }

  /**
   * Delete user account (GDPR-compliant soft delete)
   * Anonymizes user by:
   * 1. Creating a new anonymized user (auto-incremented ID)
   * 2. Transferring all feedback, points, and user creation tokens to the anonymized user
   * 3. Deleting the original user (cascades to sessions, password reset tokens, etc.)
   */
  async deleteUserAccount(userId: number): Promise<void> {
    await database().transaction(async (tx) => {
      const [anonymizedUser] = await tx
        .insert(users)
        .values({
          email: `deleted-user-${Date.now()}@deleted.local`,
          username: `deleted-user`,
          passwordHash: null,
          role: 'student',
          superuser: false,
          referralCode: null, // GDPR: Remove referral code
          referredByUserId: null // Anonymized user has no referrer
        })
        .returning({ id: users.id })

      // Step 2: Update foreign keys to point to anonymized user
      // Update feedback submissions
      await tx
        .update(feedbackFull)
        .set({ userId: anonymizedUser.id })
        .where(eq(feedbackFull.userId, userId))

      // Update point registry (transfer points to anonymized user)
      await tx
        .update(pointRegistry)
        .set({ userId: anonymizedUser.id })
        .where(eq(pointRegistry.userId, userId))

      // Update user creation tokens (for invites created by this user)
      await tx
        .update(userCreationTokens)
        .set({ createdBy: anonymizedUser.id })
        .where(eq(userCreationTokens.createdBy, userId))

      // Update referees to point to anonymized user (preserve referral relationships)
      await tx
        .update(users)
        .set({ referredByUserId: anonymizedUser.id })
        .where(eq(users.referredByUserId, userId))

      // Transfer chats and their per-answer feedback. These FKs are deliberately
      // NOT ON DELETE CASCADE: if this transfer is ever forgotten, the delete
      // below fails loudly instead of silently destroying chat history.
      // `authService.deleteAccount.test.ts` is the tripwire for exactly that.
      await tx
        .update(chats)
        .set({ userId: anonymizedUser.id })
        .where(eq(chats.userId, userId))

      await tx
        .update(chatMessageFeedback)
        .set({ userId: anonymizedUser.id })
        .where(eq(chatMessageFeedback.userId, userId))

      // Chat access requests carry an email, which is personal data the
      // anonymised account must not keep. Drop them rather than transferring:
      // they are a waitlist, and a deleted account does not want to be on it.
      // Match by address too: a request sent while logged out has no user id,
      // only the same email.
      const [{ email }] = await tx
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, userId))
      await tx
        .delete(chatAccessRequests)
        .where(
          or(
            eq(chatAccessRequests.userId, userId),
            eq(chatAccessRequests.email, email.trim().toLowerCase())
          )
        )

      // Step 3: Delete original user (cascades to sessions, passwordResetTokens)
      await tx.delete(users).where(eq(users.id, userId))
    })
  }

  /**
   * Create magic link token for email
   * If reuseRequestId is provided, validates it belongs to expired token with same email
   * AND that the requestId was originally created within the reuse window
   * This allows cross-device verification (mobile polling → desktop verification)
   * while preventing indefinite requestId reuse
   *
   * @deprecated Use createOtpToken instead. Magic links are being replaced by OTP authentication.
   */
  async createMagicLinkToken(
    email: string,
    reuseRequestId?: string,
    referralCode?: string
  ): Promise<MagicLinkToken & { token: string; requestId: string | null }> {
    const token = generateSecureToken(32)
    const tokenHash = await hashToken(token)
    const expiresAt = new Date(Date.now() + TOKEN_EXPIRATION_MS.MAGIC_LINK)

    // Determine requestId: validate provided requestId, reuse from recent request, or generate new
    let requestId: string | null = null

    // If requestId provided, validate it belongs to expired token with same email
    // if (enablePolling) {
    if (reuseRequestId) {
      // Get the earliest creation time for this requestId to prevent indefinite reuse
      const [earliestToken] = await database()
        .select({
          earliestCreatedAt: min(magicLinkTokens.createdAt)
        })
        .from(magicLinkTokens)
        .where(
          and(
            eq(magicLinkTokens.requestId, reuseRequestId),
            eq(magicLinkTokens.email, email.toLowerCase())
          )
        )

      // Validate:
      // 1. RequestId exists
      // 2. First token with this requestId was created within reuse window
      const now = new Date()
      const reuseWindowStart = new Date(
        now.getTime() - MAGIC_LINK_CONFIG.REQUEST_ID_REUSE_WINDOW_MS
      )

      if (
        earliestToken &&
        earliestToken.earliestCreatedAt &&
        earliestToken.earliestCreatedAt > reuseWindowStart
      ) {
        requestId = reuseRequestId
      }
    }

    // If no valid requestId to reuse, generate a random one
    if (!requestId) {
      requestId = generateSecureToken(32)
    }
    // }

    const [magicToken] = await database()
      .insert(magicLinkTokens)
      .values({
        email: email.toLowerCase(),
        tokenHash,
        requestId,
        referralCode: referralCode || null,
        expiresAt
      })
      .returning()

    return {
      ...magicToken,
      token
    }
  }

  /**
   * Find valid magic link token
   *
   * @deprecated Magic links are being replaced by OTP authentication.
   */
  async findMagicLinkToken(token: string): Promise<MagicLinkToken | null> {
    const tokenHash = await hashToken(token)

    const [magicToken] = await database()
      .select()
      .from(magicLinkTokens)
      .where(
        and(
          eq(magicLinkTokens.tokenHash, tokenHash),
          gt(magicLinkTokens.expiresAt, new Date()),
          isNull(magicLinkTokens.usedAt)
        )
      )
      .limit(1)

    return magicToken || null
  }

  /**
   * Find magic link token even if expired
   * Used to retrieve requestId from expired tokens
   *
   * @deprecated Magic links are being replaced by OTP authentication.
   */
  async findMagicLinkTokenIncludingExpired(
    token: string
  ): Promise<MagicLinkToken | null> {
    const tokenHash = await hashToken(token)

    const [magicToken] = await database()
      .select()
      .from(magicLinkTokens)
      .where(
        and(
          eq(magicLinkTokens.tokenHash, tokenHash),
          isNull(magicLinkTokens.usedAt) // Still must be unused
        )
      )
      .limit(1)

    return magicToken || null
  }

  /**
   * Use magic link token - creates user if doesn't exist, returns session
   *
   * @deprecated Use verifyOtpToken instead. Magic links are being replaced by OTP authentication.
   */
  async useMagicLinkToken(
    token: string
  ): Promise<
    (Session & { accessToken: string; refreshToken: string; user: User }) | null
  > {
    const tokenData = await this.findMagicLinkToken(token)
    if (!tokenData) return null

    // Find or create user
    let user = await this.findUserByEmail(tokenData.email)

    if (!user) {
      // Auto-create student user on first sign-in with referral tracking
      const username = tokenData.email.split('@')[0]
      user = await this.createUser(
        {
          email: tokenData.email,
          username,
          role: 'student'
        },
        { referralCode: tokenData.referralCode || undefined }
      )
      const referrer = user.referredByUserId
        ? await this.findUserById(user.referredByUserId)
        : null
      sendNewSignupNotification(this.env, user.email, referrer?.email)
    }

    // Create session and mark token as used in transaction
    const result = await database().transaction(async (tx) => {
      const session = await this.createSession(user!.id, user!.role)

      await tx
        .update(magicLinkTokens)
        .set({ usedAt: new Date() })
        .where(eq(magicLinkTokens.id, tokenData.id))

      return { ...session, user: user! }
    })

    return result
  }

  /**
   * Verify a magic link via requestId (polling endpoint)
   * If magic link has been used (email clicked), creates session
   * Allows re-verification within idempotency window to support multiple devices
   * Returns null for all non-success cases to prevent timing attacks
   *
   * Note: Uses the EARLIEST usedAt timestamp across all tokens with this requestId
   * to prevent extending the freshness window by requesting new tokens
   *
   * @deprecated Magic links are being replaced by OTP authentication.
   */
  async verifyMagicLinkByRequestId(requestId: string): Promise<
    | (Session & {
        accessToken: string
        refreshToken: string
        user: User
      })
    | null
  > {
    const now = new Date()
    const idempotencyWindowStart = new Date(
      now.getTime() - MAGIC_LINK_CONFIG.VERIFICATION_IDEMPOTENCY_WINDOW_MS
    )
    const freshnessWindowStart = new Date(
      now.getTime() - MAGIC_LINK_CONFIG.TOKEN_USAGE_FRESHNESS_WINDOW_MS
    )

    // First, get the earliest usedAt timestamp for this requestId
    // This prevents the attack where someone continuously requests new tokens
    // to extend the freshness window
    const [earliestUsage] = await database()
      .select({
        earliestUsedAt: min(magicLinkTokens.usedAt)
      })
      .from(magicLinkTokens)
      .where(
        and(
          eq(magicLinkTokens.requestId, requestId),
          isNotNull(magicLinkTokens.usedAt)
        )
      )

    // If no tokens have been used yet, or earliest usage is outside freshness window, return null
    if (
      !earliestUsage?.earliestUsedAt ||
      earliestUsage.earliestUsedAt <= freshnessWindowStart
    ) {
      return null
    }

    // Now find a valid token that can be verified
    // - Has been used (email link clicked)
    // - Either not verified yet OR verified within idempotency window
    const [tokenData] = await database()
      .select()
      .from(magicLinkTokens)
      .where(
        and(
          eq(magicLinkTokens.requestId, requestId),
          // Token must have been used within the freshness window
          isNotNull(magicLinkTokens.usedAt),
          gt(magicLinkTokens.usedAt, freshnessWindowStart),
          // Token must have not been verified
          // (or verified within idempotency window)
          or(
            // First verification
            isNull(magicLinkTokens.verifiedAt),
            // Or re-verification within idempotency window
            gt(magicLinkTokens.verifiedAt, idempotencyWindowStart)
          )
        )
      )
      .limit(1)

    // Return null for all failure cases
    if (!tokenData) {
      return null
    }

    // Find user (should exist because token was used)
    const user = await this.findUserByEmail(tokenData.email)

    if (!user) {
      throw new InternalServerError(
        'User should exist when verifying magic link by requestId'
      )
    }

    // Create session and mark as verified (if not verified already)
    const result = await database().transaction(async (tx) => {
      const session = await this.createSession(user.id, user.role)

      await tx
        .update(magicLinkTokens)
        .set({ verifiedAt: new Date() })
        .where(
          and(
            eq(magicLinkTokens.id, tokenData.id),
            isNull(magicLinkTokens.verifiedAt)
          )
        )

      return { ...session, user }
    })

    return result
  }

  /**
   * Check and update rate limit for email
   * Returns object with allowed status and resetAt timestamp
   *
   * @deprecated Use checkOtpRateLimit instead. Magic links are being replaced by OTP authentication.
   */
  async checkMagicLinkRateLimit(
    email: string
  ): Promise<{ allowed: boolean; resetAt?: Date }> {
    const normalizedEmail = email.toLowerCase()
    const now = new Date()
    const windowStart = new Date(
      now.getTime() - RATE_LIMIT_CONFIG.MAGIC_LINK.WINDOW_MINUTES * 60 * 1000
    )

    // Get or create rate limit record
    const [rateLimitRecord] = await database()
      .select()
      .from(magicLinkRateLimits)
      .where(eq(magicLinkRateLimits.email, normalizedEmail))
      .limit(1)

    if (!rateLimitRecord) {
      // First request - create record
      await database().insert(magicLinkRateLimits).values({
        email: normalizedEmail,
        requestCount: 1,
        windowStart: now
      })
      return { allowed: true }
    }

    // Check if window has expired
    if (rateLimitRecord.windowStart < windowStart) {
      // Reset window
      await database()
        .update(magicLinkRateLimits)
        .set({
          requestCount: 1,
          windowStart: now
        })
        .where(eq(magicLinkRateLimits.email, normalizedEmail))
      return { allowed: true }
    }

    // Check if under limit
    if (
      rateLimitRecord.requestCount < RATE_LIMIT_CONFIG.MAGIC_LINK.MAX_REQUESTS
    ) {
      // Increment count
      await database()
        .update(magicLinkRateLimits)
        .set({
          requestCount: rateLimitRecord.requestCount + 1
        })
        .where(eq(magicLinkRateLimits.email, normalizedEmail))
      return { allowed: true }
    }

    // Rate limited - calculate when window resets
    const resetAt = new Date(
      rateLimitRecord.windowStart.getTime() +
        RATE_LIMIT_CONFIG.MAGIC_LINK.WINDOW_MINUTES * 60 * 1000
    )
    return { allowed: false, resetAt }
  }

  // ============================================
  // OTP Authentication Methods
  // ============================================

  /**
   * Generate a random 6-digit OTP code
   */
  generateOtp(): string {
    // Generate a random 6-digit number (100000-999999)
    const min = Math.pow(10, OTP_CONFIG.CODE_LENGTH - 1)
    const max = Math.pow(10, OTP_CONFIG.CODE_LENGTH) - 1
    const otp = Math.floor(Math.random() * (max - min + 1)) + min
    return otp.toString()
  }

  /**
   * Check OTP rate limit (60 second cooldown between requests)
   * Returns object with allowed status and retryAfterSeconds
   */
  async checkOtpRateLimit(
    email: string
  ): Promise<{ allowed: boolean; retryAfterSeconds?: number }> {
    const normalizedEmail = email.toLowerCase()
    const now = new Date()

    // Get rate limit record
    const [rateLimitRecord] = await database()
      .select()
      .from(otpRateLimits)
      .where(eq(otpRateLimits.email, normalizedEmail))
      .limit(1)

    if (!rateLimitRecord) {
      // First request - create record
      await database().insert(otpRateLimits).values({
        email: normalizedEmail,
        lastRequestAt: now
      })
      return { allowed: true }
    }

    // Check if cooldown has passed
    const cooldownEnd = new Date(
      rateLimitRecord.lastRequestAt.getTime() +
        OTP_CONFIG.RATE_LIMIT_SECONDS * 1000
    )

    if (now >= cooldownEnd) {
      // Cooldown passed - update last request time
      await database()
        .update(otpRateLimits)
        .set({ lastRequestAt: now })
        .where(eq(otpRateLimits.email, normalizedEmail))
      return { allowed: true }
    }

    // Still in cooldown
    const retryAfterSeconds = Math.ceil(
      (cooldownEnd.getTime() - now.getTime()) / 1000
    )
    return { allowed: false, retryAfterSeconds }
  }

  /**
   * Lift the cooldown when the code could not be sent, so the student can ask
   * for another one right away.
   */
  async clearOtpRateLimit(email: string): Promise<void> {
    await database()
      .delete(otpRateLimits)
      .where(eq(otpRateLimits.email, email.toLowerCase()))
  }

  /**
   * Create OTP token for email
   * Deletes any existing active OTP tokens for the email
   */
  async createOtpToken(
    email: string,
    referralCode?: string
  ): Promise<OtpToken & { otp: string }> {
    const normalizedEmail = email.toLowerCase()
    const otp = this.generateOtp()
    const otpHash = await hashToken(otp)
    const expiresAt = new Date(Date.now() + OTP_CONFIG.EXPIRATION_MS)

    // Delete any existing active OTP tokens for this email
    await database()
      .delete(otpTokens)
      .where(
        and(
          eq(otpTokens.email, normalizedEmail),
          isNull(otpTokens.usedAt),
          gt(otpTokens.expiresAt, new Date())
        )
      )

    // Create new OTP token
    const [otpToken] = await database()
      .insert(otpTokens)
      .values({
        email: normalizedEmail,
        otpHash,
        referralCode: referralCode || null,
        expiresAt
      })
      .returning()

    return {
      ...otpToken,
      otp
    }
  }

  /**
   * Verify OTP token and create session
   * Tracks attempts and returns attemptsRemaining on failure
   */
  async verifyOtpToken(
    email: string,
    otp: string
  ): Promise<
    | (Session & {
        accessToken: string
        refreshToken: string
        user: User
        /** True when this sign-in created the account. */
        isNewUser: boolean
      })
    | { error: string; attemptsRemaining?: number }
  > {
    const normalizedEmail = email.toLowerCase()
    const now = new Date()

    // Find the most recent valid (unexpired, unused) OTP token for this email
    const [otpToken] = await database()
      .select()
      .from(otpTokens)
      .where(
        and(
          eq(otpTokens.email, normalizedEmail),
          gt(otpTokens.expiresAt, now),
          isNull(otpTokens.usedAt),
          lt(otpTokens.attempts, OTP_CONFIG.MAX_ATTEMPTS)
        )
      )
      .orderBy(otpTokens.createdAt)
      .limit(1)

    if (!otpToken) {
      return { error: 'Invalid or expired code. Please request a new one.' }
    }

    // Verify the OTP hash
    const otpHash = await hashToken(otp)
    const isValid = otpToken.otpHash === otpHash

    if (!isValid) {
      // Increment attempts
      const newAttempts = otpToken.attempts + 1
      await database()
        .update(otpTokens)
        .set({ attempts: newAttempts })
        .where(eq(otpTokens.id, otpToken.id))

      const attemptsRemaining = OTP_CONFIG.MAX_ATTEMPTS - newAttempts

      if (attemptsRemaining <= 0) {
        return { error: 'Too many failed attempts. Please request a new code.' }
      }

      return {
        error: 'Invalid code. Please try again.',
        attemptsRemaining
      }
    }

    // OTP is valid - find or create user
    let user = await this.findUserByEmail(normalizedEmail)
    // Whether this sign-in IS the signup. Reported to the client so the funnel
    // can separate "the chat acquired a user" from "the chat made an existing
    // user log in", which are very different claims about the feature.
    const isNewUser = !user

    if (!user) {
      // Auto-create student user on first sign-in with referral tracking
      const username = normalizedEmail.split('@')[0]
      user = await this.createUser(
        {
          email: normalizedEmail,
          username,
          role: 'student'
        },
        { referralCode: otpToken.referralCode || undefined }
      )
      const referrer = user.referredByUserId
        ? await this.findUserById(user.referredByUserId)
        : null
      sendNewSignupNotification(this.env, user.email, referrer?.email)
    }

    // Create session and mark OTP as used in transaction
    const result = await database().transaction(async (tx) => {
      const session = await this.createSession(user!.id, user!.role)

      await tx
        .update(otpTokens)
        .set({ usedAt: new Date() })
        .where(eq(otpTokens.id, otpToken.id))

      return { ...session, user: user! }
    })

    return { ...result, isNewUser }
  }
}
