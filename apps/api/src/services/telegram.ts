import {
  CORRECTION_REQUEST_FIELD_LABELS,
  Course,
  Degree,
  Faculty,
  REPORT_CATEGORY_LABELS,
  type CorrectionRequestField,
  type ReportCategory
} from '@uni-feedback/db/schema'
import {
  formatSchoolYearString,
  getFeedbackPermalinkUrl,
  getWorkloadLabel
} from '@uni-feedback/utils'

// Telegram
interface SendToTelegramOptions {
  /**
   * Pass `null` for messages that quote text a student typed. Telegram rejects
   * the whole request when Markdown entities do not balance, and an underscore
   * or asterisk in someone's free-form answer is enough to do that.
   */
  parseMode?: 'Markdown' | null
}

export async function sendToTelegram(
  env: Env,
  message: string,
  options: SendToTelegramOptions = {}
) {
  const { parseMode = 'Markdown' } = options

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    console.warn(
      'TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not set. Skipping telegram notification.'
    )
    console.log('Message:')
    console.log(message)
    return null
  }

  const url = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`
  const payload = {
    chat_id: env.TELEGRAM_CHAT_ID,
    text: message.slice(0, 4096),
    ...(parseMode ? { parse_mode: parseMode } : {})
  }

  const requestOptions = {
    method: 'post',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  }

  // A notification must never fail the request that triggered it: the caller
  // has usually already saved something (feedback 4402 and 4412 were saved,
  // then answered 500 because this fetch threw). Log and move on.
  try {
    const response = await fetch(url, requestOptions)
    if (!response.ok) {
      console.error(
        'Telegram notification rejected:',
        response.status,
        await response.text().catch(() => '')
      )
    }
    return response
  } catch (error) {
    console.error('Telegram notification failed:', error)
    return null
  }
}

function getStarsString(rating: number) {
  // return `${rating} - ${'⭐️'.repeat(rating)}`
  // return '⭐️'.repeat(rating) + ` (${rating})`
  return '⭐️'.repeat(rating)
}

interface SendCourseReviewReceivedArgs {
  id: number
  email: string
  schoolYear: number
  course: Pick<Course, 'id' | 'name'>
  degree: Degree
  faculty: Faculty
  rating: number
  workloadRating: number
  comment: string | null
  pointsEarned: number
}

export async function sendCourseReviewReceived(
  env: Env,
  args: SendCourseReviewReceivedArgs
) {
  const {
    id,
    schoolYear,
    course,
    degree,
    faculty,
    email,
    rating,
    workloadRating,
    comment,
    pointsEarned
  } = args

  const ratingStars = getStarsString(rating)
  const workloadLabel = getWorkloadLabel(workloadRating)

  const manageFeedbackUrl = `${env.DASHBOARD_URL}/feedback/${id}`
  const viewFeedbackUrl = getFeedbackPermalinkUrl(
    env.WEBSITE_URL,
    course.id,
    id
  )

  const message = `
🎉 New Feedback!!

🎓: ${faculty.shortName} > ${degree.name} > ${course.name} > ${formatSchoolYearString(schoolYear, { yearFormat: 'long' })}

${ratingStars} - ${workloadLabel}${comment ? '\n' + comment : ''}

---
🆔: Feedback #${id}
👤: ${email}
💰: +${pointsEarned} pts
[👀 View Feedback](${viewFeedbackUrl})
[📝 Manage Feedback](${manageFeedbackUrl})

Keep up the amazing work! Your platform is helping students make better course decisions! 🚀
`.trim()
  return sendToTelegram(env, message)
}

interface SendFeedbackEditedArgs {
  id: number
  email: string
  course: Pick<Course, 'id' | 'name'>
  degree: Pick<Degree, 'name'>
  faculty: Pick<Faculty, 'shortName'>
  before: {
    schoolYear: number | null
    rating: number
    workloadRating: number | null
    comment: string | null
    points: number
  }
  after: {
    schoolYear: number | null
    rating: number
    workloadRating: number | null
    comment: string | null
    points: number
  }
}

export async function sendFeedbackEdited(
  env: Env,
  args: SendFeedbackEditedArgs
) {
  const { id, email, course, degree, faculty, before, after } = args

  const formatYear = (year: number | null) =>
    year === null
      ? 'none'
      : formatSchoolYearString(year, { yearFormat: 'long' })
  const formatWorkload = (rating: number | null) =>
    rating === null ? 'none' : getWorkloadLabel(rating)

  // The school year is part of the course breadcrumb, so show the move there
  // instead of a stale-looking single year.
  const schoolYearChanged = before.schoolYear !== after.schoolYear
  const headerSchoolYear = schoolYearChanged
    ? `${formatYear(before.schoolYear)} → ${formatYear(after.schoolYear)}`
    : formatYear(after.schoolYear)

  const changes: string[] = []

  if (before.rating !== after.rating) {
    changes.push(
      `⭐️ Rating: ${getStarsString(before.rating)} → ${getStarsString(after.rating)}`
    )
  }
  if (before.workloadRating !== after.workloadRating) {
    changes.push(
      `🏋️ Workload: ${formatWorkload(before.workloadRating)} → ${formatWorkload(after.workloadRating)}`
    )
  }
  if (schoolYearChanged) {
    changes.push(
      `📅 School year: ${formatYear(before.schoolYear)} → ${formatYear(after.schoolYear)}`
    )
  }
  if (before.points !== after.points) {
    const delta = after.points - before.points
    changes.push(
      `💰 Points: ${before.points} → ${after.points} (${delta > 0 ? '+' : ''}${delta})`
    )
  }
  if (before.comment !== after.comment) {
    changes.push(
      `💬 Comment:\nBefore: ${before.comment ?? 'none'}\nAfter: ${after.comment ?? 'none'}`
    )
  }

  const manageFeedbackUrl = `${env.DASHBOARD_URL}/feedback/${id}`
  const viewFeedbackUrl = getFeedbackPermalinkUrl(
    env.WEBSITE_URL,
    course.id,
    id
  )

  const message = `
✏️ Feedback Edited!

🎓: ${faculty.shortName} > ${degree.name} > ${course.name} > ${headerSchoolYear}

📝 What changed:
${changes.length > 0 ? changes.join('\n') : 'Nothing (no tracked fields changed)'}

---
📄 Full feedback now:
${getStarsString(after.rating)} - ${formatWorkload(after.workloadRating)} - ${formatYear(after.schoolYear)}${after.comment ? '\n' + after.comment : '\n(no comment)'}

---
🆔: Feedback #${id}
👤: ${email}
💰: ${after.points} pts
[👀 View Feedback](${viewFeedbackUrl})
[📝 Manage Feedback](${manageFeedbackUrl})
`.trim()

  return sendToTelegram(env, message)
}

interface AdminChangeNotificationArgs {
  adminEmail: string
  adminUsername: string
  resourceType: string
  resourceId: string | number
  resourceName: string
  resourceShortName?: string
  action: 'updated' | 'created' | 'deleted' | 'added' | 'removed'
  changes?: Array<{
    field: string
    oldValue: unknown
    newValue: unknown
  }>
  addedItem?: string
  removedItem?: string
}

export async function sendAdminChangeNotification(
  env: Env,
  args: AdminChangeNotificationArgs
) {
  const {
    adminEmail,
    adminUsername,
    resourceType,
    resourceId,
    resourceName,
    resourceShortName,
    action,
    changes,
    addedItem,
    removedItem
  } = args

  let resourceDisplay = resourceName
  if (resourceShortName) {
    resourceDisplay = `${resourceShortName} - ${resourceName}`
  }

  let changesText = ''
  if (changes && changes.length > 0) {
    changesText =
      '\n\n📝 Changes:\n' +
      changes
        .map((change) => {
          const oldVal =
            change.oldValue === null ? 'null' : change.oldValue || 'empty'
          const newVal =
            change.newValue === null ? 'null' : change.newValue || 'empty'
          return `• ${change.field}: "${oldVal}" → "${newVal}"`
        })
        .join('\n')
  } else if (addedItem) {
    changesText = `\n\n➕ Added: ${addedItem}`
  } else if (removedItem) {
    changesText = `\n\n➖ Removed: ${removedItem}`
  }

  const actionEmoji =
    {
      updated: '✏️',
      created: '➕',
      deleted: '🗑️',
      added: '➕',
      removed: '➖'
    }[action] || '🔧'

  const message = `
${actionEmoji} ADMIN CHANGE ALERT! ${actionEmoji}

An admin just ${action} a ${resourceType} in the system.

👤 Admin: ${adminUsername} (${adminEmail})
📋 Resource: ${resourceType} #${resourceId}
🏷️ Name: ${resourceDisplay}
🔧 Action: ${action.toUpperCase()}${changesText}

🕒 Timestamp: ${new Date().toISOString()}
`.trim()

  return sendToTelegram(env, message)
}

interface SendEmailStatusNotificationArgs {
  email: string
  emailType: string
  success: boolean
  error?: string
}

export async function sendEmailStatusNotification(
  env: Env,
  args: SendEmailStatusNotificationArgs
) {
  const { email, emailType, success, error } = args

  const statusEmoji = success ? '✅' : '❌'
  const statusText = success ? 'SUCCESS' : 'FAILED'

  let message = `
${statusEmoji} EMAIL ${statusText} ${statusEmoji}

📧 Email Type: ${emailType}
📬 Recipient: ${email}
🕒 Timestamp: ${new Date().toISOString()}`

  if (!success && error) {
    message += `\n\n❌ Error: ${error}`
  }

  message = message.trim()

  // Plain text: an underscore in the address or in the error name
  // (`rate_limit_exceeded`) would make Telegram reject a Markdown message
  return sendToTelegram(env, message, { parseMode: null })
}

export async function sendNewSignupNotification(
  env: Env,
  email: string,
  referredByEmail?: string | null
) {
  const referralLine = referredByEmail
    ? `\n🤝 Referred by: ${referredByEmail}`
    : ''

  const message = `
🎉 NEW SIGNUP! 🎉

A new user has signed up on Uni Feedback!

📧 Email: ${email}${referralLine}
🕒 Timestamp: ${new Date().toISOString()}

Welcome aboard! 🚀
`.trim()

  return sendToTelegram(env, message)
}

interface SendAnalysisUpdateNotificationArgs {
  env: Env
  adminEmail: string
  feedbackId: number
  oldAnalysis: {
    hasTeaching: boolean
    hasAssessment: boolean
    hasMaterials: boolean
    hasTips: boolean
    wordCount: number
  } | null
  newAnalysis: {
    hasTeaching: boolean
    hasAssessment: boolean
    hasMaterials: boolean
    hasTips: boolean
    wordCount: number
  }
  oldPoints: number | null
  newPoints: number | null
  dashboardLink: string
}

interface SendReportNotificationArgs {
  reportId: number
  feedbackId: number
  category: ReportCategory
  details: string
  reporterId: number
  feedbackComment: string | null
}

export async function sendReportNotification(
  env: Env,
  args: SendReportNotificationArgs
) {
  const {
    reportId,
    feedbackId,
    category,
    details,
    reporterId,
    feedbackComment
  } = args

  const categoryLabel = REPORT_CATEGORY_LABELS[category] || category
  const truncatedDetails =
    details.length > 200 ? details.slice(0, 200) + '...' : details
  const manageFeedbackUrl = `${env.DASHBOARD_URL}/feedback/${feedbackId}`

  const message = `
🚨 FEEDBACK REPORT!

A user has reported feedback for moderation.

📋 Report ID: #${reportId}
📋 Feedback ID: #${feedbackId}
👤 Reporter ID: #${reporterId}
🏷️ Category: ${categoryLabel}

💬 Details: ${truncatedDetails}

🕒 Timestamp: ${new Date().toISOString()}

🔗 Review Feedback: ${manageFeedbackUrl}

📝 Feedback Comment: ${feedbackComment}
`.trim()

  return sendToTelegram(env, message)
}

export async function sendAnalysisUpdateNotification(
  args: SendAnalysisUpdateNotificationArgs
) {
  const {
    env,
    adminEmail,
    feedbackId,
    oldAnalysis,
    newAnalysis,
    oldPoints,
    newPoints,
    dashboardLink
  } = args

  const isNewAnalysis = oldAnalysis === null

  // Build analysis changes text
  let analysisChanges = ''
  if (isNewAnalysis) {
    analysisChanges = `
📊 Analysis Created:
• Teaching: ${newAnalysis.hasTeaching ? '✅' : '❌'}
• Assessment: ${newAnalysis.hasAssessment ? '✅' : '❌'}
• Materials: ${newAnalysis.hasMaterials ? '✅' : '❌'}
• Tips: ${newAnalysis.hasTips ? '✅' : '❌'}
• Word Count: ${newAnalysis.wordCount}`
  } else {
    const changes = []
    if (oldAnalysis.hasTeaching !== newAnalysis.hasTeaching) {
      changes.push(
        `• Teaching: ${oldAnalysis.hasTeaching ? '✅' : '❌'} → ${newAnalysis.hasTeaching ? '✅' : '❌'}`
      )
    }
    if (oldAnalysis.hasAssessment !== newAnalysis.hasAssessment) {
      changes.push(
        `• Assessment: ${oldAnalysis.hasAssessment ? '✅' : '❌'} → ${newAnalysis.hasAssessment ? '✅' : '❌'}`
      )
    }
    if (oldAnalysis.hasMaterials !== newAnalysis.hasMaterials) {
      changes.push(
        `• Materials: ${oldAnalysis.hasMaterials ? '✅' : '❌'} → ${newAnalysis.hasMaterials ? '✅' : '❌'}`
      )
    }
    if (oldAnalysis.hasTips !== newAnalysis.hasTips) {
      changes.push(
        `• Tips: ${oldAnalysis.hasTips ? '✅' : '❌'} → ${newAnalysis.hasTips ? '✅' : '❌'}`
      )
    }

    if (changes.length > 0) {
      analysisChanges = '\n\n📝 Analysis Changes:\n' + changes.join('\n')
    }
  }

  // Build points changes text
  let pointsText = ''
  if (newPoints !== null) {
    if (oldPoints === null) {
      pointsText = `\n\n💰 Points Awarded: ${newPoints} points`
    } else if (oldPoints !== newPoints) {
      pointsText = `\n\n💰 Points Updated: ${oldPoints} → ${newPoints} points (${newPoints > oldPoints ? '+' : ''}${newPoints - oldPoints})`
    }
  }

  const message = `
🔍 FEEDBACK ANALYSIS ${isNewAnalysis ? 'CREATED' : 'UPDATED'}! 🔍

An admin just ${isNewAnalysis ? 'created' : 'updated'} feedback analysis.

👤 Admin: ${adminEmail}
📋 Feedback ID: #${feedbackId}${analysisChanges}${pointsText}

🔗 View Feedback: ${dashboardLink}

🕒 Timestamp: ${new Date().toISOString()}
`.trim()

  return sendToTelegram(env, message)
}

interface SendReportGenerationAlertArgs {
  courseId: number
  schoolYear: number
  success: boolean
  error?: string
}

export async function sendReportGenerationAlert(
  env: Env,
  args: SendReportGenerationAlertArgs
) {
  const { courseId, schoolYear, success, error } = args

  const statusEmoji = success ? '✅' : '❌'
  const statusText = success ? 'SUCCESS' : 'FAILED'

  let message = `
${statusEmoji} COURSE REPORT GENERATION ${statusText} ${statusEmoji}

📋 Course ID: ${courseId}
📅 School Year: ${schoolYear}
🕒 Timestamp: ${new Date().toISOString()}`

  if (!success && error) {
    message += `\n\n❌ Error: ${error}`
  }

  message = message.trim()

  return sendToTelegram(env, message)
}

interface SendDegreeReportGenerationAlertArgs {
  degreeId: number
  schoolYear: number
  success: boolean
  error?: string
}

export async function sendDegreeReportGenerationAlert(
  env: Env,
  args: SendDegreeReportGenerationAlertArgs
) {
  const { degreeId, schoolYear, success, error } = args

  const statusEmoji = success ? '✅' : '❌'
  const statusText = success ? 'SUCCESS' : 'FAILED'

  let message = `
${statusEmoji} SEMESTER REPORT GENERATION ${statusText} ${statusEmoji}

🎓 Degree ID: ${degreeId}
📅 School Year: ${schoolYear}
🕒 Timestamp: ${new Date().toISOString()}`

  if (!success && error) {
    message += `\n\n❌ Error: ${error}`
  }

  message = message.trim()

  return sendToTelegram(env, message)
}

interface SendCorrectionRequestNotificationArgs {
  correctionRequestId: number
  courseId: number
  courseName: string
  field: CorrectionRequestField
  notes: string
  currentValue?: string | null
  userId: number
  userEmail: string
}

export async function sendCorrectionRequestNotification(
  env: Env,
  args: SendCorrectionRequestNotificationArgs
) {
  const {
    correctionRequestId,
    courseId,
    courseName,
    field,
    notes,
    currentValue,
    userId,
    userEmail
  } = args

  const fieldLabel = CORRECTION_REQUEST_FIELD_LABELS[field] || field
  const viewCourseUrl = `${env.WEBSITE_URL}/courses/${courseId}`
  const editCourseUrl = `${env.DASHBOARD_URL}/courses/${courseId}`

  const message = `
✏️ CORRECTION REQUEST!

A user has reported incorrect course information.

📋 Request ID: #${correctionRequestId}
📚 Course: ${courseName} (#${courseId})
👤 User: ${userEmail} (#${userId})
🏷️ Field: ${fieldLabel}
${currentValue ? `📖 Current Value: ${currentValue}\n` : ''}
💬 Notes: ${notes}

🕒 Timestamp: ${new Date().toISOString()}
[👀 View Course](${viewCourseUrl})
[✏️ Edit Course](${editCourseUrl})
`.trim()

  return sendToTelegram(env, message)
}

interface SendFeedbackExportNotificationArgs {
  userEmail: string
  filters: {
    faculty_id?: number
    faculty_name?: string | null
    degree_id?: number
    degree_name?: string | null
    course_id?: number
    course_name?: string | null
    terms?: string[]
    school_year?: number
    from_school_year?: number
    to_school_year?: number
    rating?: number
    from_rating?: number
    to_rating?: number
    workload_rating?: number
    from_workload_rating?: number
    to_workload_rating?: number
    has_comment?: boolean
    is_approved?: boolean | null
    created_after?: string
    created_before?: string
  }
}

export async function sendFeedbackExportNotification(
  env: Env,
  args: SendFeedbackExportNotificationArgs
) {
  const { userEmail, filters } = args

  // Build resource hierarchy header if available
  const hierarchyParts: string[] = []
  if (filters.faculty_name) hierarchyParts.push(filters.faculty_name)
  if (filters.degree_name) hierarchyParts.push(filters.degree_name)
  if (filters.course_name) hierarchyParts.push(filters.course_name)

  let resourceHeader = ''
  if (hierarchyParts.length > 0) {
    resourceHeader = `\n🎓 ${hierarchyParts.join(' > ')}\n`
  }

  // Format filters for the message
  const filterDetails: string[] = []

  // Show names instead of IDs when available
  if (filters.faculty_id !== undefined && !filters.faculty_name)
    filterDetails.push(`Faculty ID: ${filters.faculty_id}`)
  if (filters.degree_id !== undefined && !filters.degree_name)
    filterDetails.push(`Degree ID: ${filters.degree_id}`)
  if (filters.course_id !== undefined && !filters.course_name)
    filterDetails.push(`Course ID: ${filters.course_id}`)

  if (filters.school_year !== undefined)
    filterDetails.push(`School Year: ${filters.school_year}`)
  if (filters.from_school_year !== undefined)
    filterDetails.push(`From School Year: ${filters.from_school_year}`)
  if (filters.to_school_year !== undefined)
    filterDetails.push(`To School Year: ${filters.to_school_year}`)
  if (filters.rating !== undefined)
    filterDetails.push(`Rating: ${filters.rating}`)
  if (filters.from_rating !== undefined)
    filterDetails.push(`From Rating: ${filters.from_rating}`)
  if (filters.to_rating !== undefined)
    filterDetails.push(`To Rating: ${filters.to_rating}`)
  if (filters.workload_rating !== undefined)
    filterDetails.push(`Workload: ${getWorkloadLabel(filters.workload_rating)}`)
  if (filters.from_workload_rating !== undefined)
    filterDetails.push(
      `From Workload: ${getWorkloadLabel(filters.from_workload_rating)}`
    )
  if (filters.to_workload_rating !== undefined)
    filterDetails.push(
      `To Workload: ${getWorkloadLabel(filters.to_workload_rating)}`
    )
  if (filters.has_comment !== undefined)
    filterDetails.push(`Has Comment: ${filters.has_comment}`)
  if (filters.is_approved !== undefined)
    filterDetails.push(
      `Approved: ${filters.is_approved === null ? 'all' : filters.is_approved}`
    )
  if (filters.created_after !== undefined)
    filterDetails.push(`Created After: ${filters.created_after}`)
  if (filters.created_before !== undefined)
    filterDetails.push(`Created Before: ${filters.created_before}`)
  if (filters.terms && filters.terms.length > 0)
    filterDetails.push(`Terms: ${filters.terms.join(', ')}`)

  const message = `
📊 FEEDBACK EXPORT

A user has exported feedback data.${resourceHeader}
👤 User: ${userEmail}
🕒 Timestamp: ${new Date().toISOString()}

🔍 Filters:
${filterDetails.length > 0 ? filterDetails.map((f) => `• ${f}`).join('\n') : '• No filters applied'}
`.trim()

  return sendToTelegram(env, message)
}

const CHAT_ACCESS_ROLE_LABELS: Record<string, string> = {
  high_school: 'In high school',
  bachelor: 'Doing a bachelor',
  masters: 'Doing a master or PhD',
  finished: 'Already finished a degree',
  applying: 'Wants to apply to university',
  want_masters: 'Wants to do a master',
  changing_university: 'Wants to change university',
  university_not_listed: 'University not on Uni Feedback',
  studying_abroad: 'Studies outside Portugal',
  other: 'Something else'
}

interface SendChatAccessRequestNotificationArgs {
  email: string
  source?: string | null
  /** Short names of the faculties they picked, already resolved. */
  faculties?: string[]
  otherUniversities?: string
  /** Every option they picked. The combinations are the point, so all are shown. */
  roles?: string[]
  locale?: string
  question?: string
  /** Set when the person already had an account. */
  userId?: number | null
  /**
   * A second submission from the same address. Rows are appended, never
   * replaced (0042), so this is a person telling us more, not a correction.
   */
  isRepeat?: boolean
}

/**
 * Someone asked to be let into the chat.
 *
 * Sent as plain text rather than Markdown: the message quotes a question the
 * person typed, and an unbalanced `_` or `*` in it would make Telegram reject
 * the whole request.
 */
export async function sendChatAccessRequestNotification(
  env: Env,
  args: SendChatAccessRequestNotificationArgs
) {
  const {
    email,
    source,
    faculties,
    otherUniversities,
    roles,
    locale,
    question,
    userId,
    isRepeat
  } = args

  const lines = [
    isRepeat
      ? '🔓 CHAT ACCESS REQUEST (asked before)'
      : '🔓 CHAT ACCESS REQUEST',
    '',
    `📧 ${email}`
  ]

  if (userId) lines.push(`👤 Logged in, user #${userId}`)
  if (roles?.length) {
    const labels = roles.map((r) => CHAT_ACCESS_ROLE_LABELS[r] ?? r)
    lines.push(`🙋 Who: ${labels.join(' + ')}`)
  }
  if (faculties?.length) lines.push(`🎓 Universities: ${faculties.join(', ')}`)
  if (otherUniversities) lines.push(`🏫 Other: ${otherUniversities}`)
  if (source) lines.push(`📍 Source: ${source}`)
  if (locale) lines.push(`🌐 Locale: ${locale}`)

  if (question) {
    lines.push('', '❓ Question they wanted to ask:', question)
  }

  return sendToTelegram(env, lines.join('\n').trim(), { parseMode: null })
}
