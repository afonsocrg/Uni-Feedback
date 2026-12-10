import type { JourneyDegree, JourneyDegreeInput } from './journey'
import type { CourseOffering } from './types'
import {
  apiDelete,
  apiGet,
  apiPost,
  apiPostBlob,
  apiPostFormData,
  apiPut
} from './utils'

// Generic Pagination Types
export interface PaginatedResponse<T> {
  data: T[]
  total: number
  page: number
  limit: number
  totalPages: number
}

// Admin Stats Types
export interface AdminStats {
  totalUsers: number
  totalCourses: number
  totalFeedback: number
  totalDegrees: number
  totalFaculties: number
  recentFeedbackCount: number
}

// Admin Users Types
export interface AdminUser {
  id: number
  email: string
  username: string
  superuser: boolean
  createdAt: string
  lastLoginAt: string | null
}

export interface AdminUsersResponse {
  users: AdminUser[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export interface AdminUsersQuery {
  page?: number
  limit?: number
  search?: string
}

export type AdminUserRole = 'student' | 'admin' | 'super_admin'

export interface AdminUserDetail {
  id: number
  email: string
  username: string
  role: AdminUserRole
  superuser: boolean
  referralCode: string | null
  instagramHandle: string | null
  referredByUserId: number | null
  referredByEmail: string | null
  createdAt: string
  updatedAt: string
  feedbackCount: number
  approvedFeedbackCount: number
  chatCount: number
  referralCount: number
  journeyDegreeCount: number
}

export interface AdminUserChatStats {
  chats: number
  deletedChats: number
  questions: number
  answers: number
  costMicros: number
  helpful: number
  notHelpful: number
  firstChatAt: string | null
  lastChatAt: string | null
}

export interface AdminReferredUser {
  id: number
  email: string
  username: string
  createdAt: string
  feedbackCount: number
  approvedFeedbackCount: number
}

export interface AdminUserSearchResult {
  id: number
  email: string
  username: string
}

export interface AdminUserUpdateData {
  email?: string
  username?: string
  instagramHandle?: string | null
  /** Superuser only */
  role?: AdminUserRole
}

// Admin Courses Types
export interface AdminCourse {
  id: number
  name: string
  acronym: string
  ects: number | null
  degreeId: number
  degreeName: string
  degreeAcronym: string
  facultyId: number
  facultyName: string
  facultyShortName: string
  totalFeedbackCount: number
  offerings: CourseOffering[]
  /** Last school year taught (2025 = 2025/2026); null = still taught */
  lastTaughtYear: number | null
  createdAt: string
}

export interface AdminCoursesQuery {
  page?: number
  limit?: number
  search?: string
  degree_id?: number
  faculty_id?: number
  term?: string
  /** Column to order by; omitted means alphabetical */
  sort_by?: AdminCoursesSortBy
  sort_dir?: 'asc' | 'desc'
}

export type AdminCoursesSortBy = 'feedback_count'

export interface AdminCoursesResponse {
  courses: AdminCourse[]
  total: number
  page: number
  limit: number
  totalPages: number
}

// Admin Course Detail Types
export interface AdminCourseDetail {
  id: number
  name: string
  acronym: string
  ects: number | null
  offerings: CourseOffering[]
  description: string | null
  bibliography: string | null
  assessment: string | null
  hasMandatoryExam: boolean | null
  /** Last school year taught (2025 = 2025/2026); null = still taught */
  lastTaughtYear: number | null
  degreeId: number
  degreeName: string
  degreeAcronym: string
  facultyId: number
  facultyName: string
  facultyShortName: string
  totalFeedbackCount: number
  createdAt: string
  updatedAt: string
}

export interface CourseUpdateData {
  name?: string
  acronym?: string
  ects?: number | null
  description?: string | null
  bibliography?: string | null
  assessment?: string | null
  hasMandatoryExam?: boolean | null
  lastTaughtYear?: number | null
}

export interface AllTermsResponse {
  terms: string[]
}

// Admin Degrees Types
export interface AdminDegree {
  id: number
  name: string
  acronym: string
  type: string
  facultyId: number
  facultyName: string
  facultyShortName: string
  courseCount: number
  createdAt: string
}

export interface AdminDegreePartner {
  simgesUnitId: number
  /** Set when the partner is a faculty on the site */
  facultyId: number | null
  name: string
  shortName: string | null
  universityName: string | null
  /** Website (or SIMGES page) of a partner that is not on the site */
  externalUrl: string | null
  simgesKey: string
  source: 'simges' | 'manual'
}

export interface AdminDegreeDetail {
  id: number
  name: string
  acronym: string
  type: string
  description: string | null
  facultyId: number
  facultyName: string
  facultyShortName: string
  courseCount: number
  /** Partner schools of a joint degree; empty for most degrees */
  partners: AdminDegreePartner[]
  reportOptions: {
    curriculumYears: number[]
    terms: string[]
  }
  createdAt: string
  updatedAt: string
}

export interface DegreeUpdateData {
  name?: string
  acronym?: string
  type?: string
  description?: string | null
}

export interface DegreeTypesResponse {
  types: string[]
}

export interface AdminDegreesQuery {
  page?: number
  limit?: number
  search?: string
  faculty_id?: number
  type?: string
  /** Column to order by; omitted means alphabetical */
  sort_by?: AdminDegreesSortBy
  sort_dir?: 'asc' | 'desc'
}

export type AdminDegreesSortBy =
  | 'faculty'
  | 'type'
  | 'acronym'
  | 'name'
  | 'course_count'

// Admin Course Groups Types
export interface AdminCourseGroup {
  id: number
  name: string
  degreeId: number
  degreeName: string
  degreeAcronym: string
  facultyName: string
  createdAt: string
}

export interface CreateCourseGroupRequest {
  name: string
  degreeId: number
}

export interface UpdateCourseGroupRequest {
  name?: string
}

export interface AdminCourseGroupsQuery {
  page?: number
  limit?: number
  search?: string
  degree_id?: number
}

// Admin Faculties Types
export interface AdminFaculty {
  id: number
  name: string
  code: string
  description: string | null
  degreeCount: number
  courseCount: number
  feedbackCount: number
  createdAt: string
}

export interface AdminFacultyDetail {
  id: number
  name: string
  shortName: string
  emailSuffixes: string[]
  degrees: AdminFacultyDegree[]
  degreeCount: number
  createdAt: string
}

export interface AdminFacultyDegree {
  id: number
  name: string
  acronym: string
  type: string
  courseCount: number
}

export interface FacultyUpdateData {
  name?: string
  shortName?: string
}

export interface AdminFacultiesResponse {
  faculties: AdminFaculty[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export interface AdminFacultiesQuery {
  page?: number
  limit?: number
  search?: string
}

// Admin Feedback Types
export interface AdminFeedbackAnalysis {
  hasTeaching: boolean
  hasAssessment: boolean
  hasMaterials: boolean
  hasTips: boolean
  wordCount: number
  createdAt?: string
  reviewedAt?: string | null
  updatedAt?: string
}

export interface AdminFeedback {
  id: number
  /** Account that submitted it; null for legacy email-only submissions */
  userId: number | null
  /** Current email of the linked account, null when userId is null */
  userEmail: string | null
  email: string | null
  schoolYear: number | null
  rating: number
  workloadRating: number | null
  comment: string | null
  approved: boolean
  approvedAt: string | null
  createdAt: string
  courseId: number
  courseName: string
  courseAcronym: string
  degreeId: number
  degreeName: string
  degreeAcronym: string
  facultyId: number
  facultyName: string
  facultyShortName: string
  analysis: AdminFeedbackAnalysis | null
  points: number | null
}

export interface AdminFeedbackDetail extends AdminFeedback {
  /** Username of the linked account, null when userId is null */
  userName: string | null
  updatedAt: string
}

export interface AdminFeedbackResponse {
  feedback: AdminFeedback[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export interface AdminFeedbackQuery {
  page?: number
  limit?: number
  course_id?: number
  degree_id?: number
  faculty_id?: number
  email?: string
  /** Only matches feedback linked to this account (email-only rows excluded) */
  user_id?: number
  approved?: boolean
  rating?: number
  workload_rating?: number
  has_comment?: boolean
  school_year?: number
  created_after?: string
  reviewed?: boolean
  /** Column to order by; omitted means newest first */
  sort_by?: AdminFeedbackSortBy
  sort_dir?: 'asc' | 'desc'
}

export type AdminFeedbackSortBy = 'rating' | 'workload_rating' | 'school_year'

export interface FeedbackExportFilters {
  faculty_id?: number
  degree_id?: number
  course_id?: number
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
  user_id?: number
}

export interface FeedbackUpdateData {
  schoolYear?: number | null
  rating?: number
  workloadRating?: number | null
  comment?: string | null
}

export interface FeedbackAnalysisUpdateData {
  hasTeaching: boolean
  hasAssessment: boolean
  hasMaterials: boolean
  hasTips: boolean
}

// API Functions

/**
 * Get admin dashboard statistics
 */
export async function getAdminStats(): Promise<AdminStats> {
  return apiGet<AdminStats>('/admin/stats')
}

/**
 * Get users for admin dashboard
 */
export async function getAdminUsers(
  query?: AdminUsersQuery
): Promise<AdminUsersResponse> {
  const params = new URLSearchParams()
  if (query?.page) params.set('page', query.page.toString())
  if (query?.limit) params.set('limit', query.limit.toString())
  if (query?.search) params.set('search', query.search)

  const url = params.toString() ? `/admin/users?${params}` : '/admin/users'
  return apiGet<AdminUsersResponse>(url)
}

/**
 * Search users by email or username (admin). At most `limit` results.
 */
export async function searchAdminUsers(
  q: string,
  limit = 20
): Promise<AdminUserSearchResult[]> {
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  params.set('limit', limit.toString())
  return apiGet<AdminUserSearchResult[]>(`/admin/users/search?${params}`)
}

/**
 * Get one user's account details (admin)
 */
export async function getAdminUserDetails(
  userId: number
): Promise<AdminUserDetail> {
  return apiGet<AdminUserDetail>(`/admin/users/${userId}`)
}

/**
 * All-time AI chat totals for one user (deleted chats included)
 */
export async function getAdminUserChatStats(
  userId: number
): Promise<AdminUserChatStats> {
  return apiGet<AdminUserChatStats>(`/admin/users/${userId}/chat-stats`)
}

/**
 * Accounts created through this user's referral link, newest first
 */
export async function getAdminUserReferrals(
  userId: number
): Promise<AdminReferredUser[]> {
  return apiGet<AdminReferredUser[]>(`/admin/users/${userId}/referrals`)
}

/**
 * A user's declared degrees, current first (admin)
 */
export async function getAdminUserJourney(
  userId: number
): Promise<{ degrees: JourneyDegree[] }> {
  return apiGet(`/admin/users/${userId}/journey`)
}

/**
 * Add a degree to a user's journey (admin)
 */
export async function addAdminUserJourneyDegree(
  userId: number,
  input: JourneyDegreeInput
): Promise<{ degree: JourneyDegree }> {
  return apiPost(`/admin/users/${userId}/journey/degrees`, input)
}

/**
 * Change a journey entry's degree or years (admin). `userDegreeId` is the
 * journey row id, not the degree id.
 */
export async function updateAdminUserJourneyDegree(
  userId: number,
  userDegreeId: number,
  input: JourneyDegreeInput
): Promise<{ degree: JourneyDegree }> {
  return apiPut(`/admin/users/${userId}/journey/degrees/${userDegreeId}`, input)
}

/**
 * Remove a degree from a user's journey (admin). `userDegreeId` is the
 * journey row id, not the degree id.
 */
export async function removeAdminUserJourneyDegree(
  userId: number,
  userDegreeId: number
): Promise<{ message: string }> {
  return apiDelete(`/admin/users/${userId}/journey/degrees/${userDegreeId}`)
}

/**
 * Update a user's basic account fields (admin; role changes need superuser)
 */
export async function updateAdminUser(
  userId: number,
  updates: AdminUserUpdateData
): Promise<{
  id: number
  email: string
  username: string
  role: AdminUserRole
  instagramHandle: string | null
  updatedAt: string
  message: string
}> {
  return apiPut(`/admin/users/${userId}`, updates)
}

/**
 * Get courses for admin dashboard
 */
export async function getAdminCourses(
  query?: AdminCoursesQuery
): Promise<AdminCoursesResponse> {
  const params = new URLSearchParams()
  if (query?.page) params.set('page', query.page.toString())
  if (query?.limit) params.set('limit', query.limit.toString())
  if (query?.search) params.set('search', query.search)
  if (query?.degree_id) params.set('degree_id', query.degree_id.toString())

  const url = params.toString() ? `/admin/courses?${params}` : '/admin/courses'
  return apiGet<AdminCoursesResponse>(url)
}

/**
 * Get faculties for admin dashboard
 */
export async function getAdminFaculties(
  query?: AdminFacultiesQuery
): Promise<AdminFacultiesResponse> {
  const params = new URLSearchParams()
  if (query?.page) params.set('page', query.page.toString())
  if (query?.limit) params.set('limit', query.limit.toString())
  if (query?.search) params.set('search', query.search)

  const url = params.toString()
    ? `/admin/faculties?${params}`
    : '/admin/faculties'
  return apiGet<AdminFacultiesResponse>(url)
}

/**
 * Get feedback for admin dashboard (legacy - use getAdminFeedbackNew instead)
 */
export async function getAdminFeedback(
  query?: AdminFeedbackQuery
): Promise<AdminFeedbackResponse> {
  const params = new URLSearchParams()
  if (query?.page) params.set('page', query.page.toString())
  if (query?.limit) params.set('limit', query.limit.toString())
  if (query?.course_id) params.set('course_id', query.course_id.toString())
  if (query?.degree_id) params.set('degree_id', query.degree_id.toString())
  if (query?.faculty_id) params.set('faculty_id', query.faculty_id.toString())
  if (query?.email) params.set('email', query.email)
  if (query?.approved !== undefined)
    params.set('approved', query.approved.toString())

  const url = params.toString()
    ? `/admin/feedback?${params}`
    : '/admin/feedback'
  return apiGet<AdminFeedbackResponse>(url)
}

/**
 * Update faculty information
 */
export async function updateFaculty(
  facultyId: number,
  updates: FacultyUpdateData
): Promise<AdminFacultyDetail> {
  return apiPut<AdminFacultyDetail>(`/admin/faculties/${facultyId}`, updates)
}

/**
 * Get faculty email suffixes
 */
export async function getFacultyEmailSuffixes(
  facultyId: number
): Promise<{ facultyId: number; emailSuffixes: string[] }> {
  return apiGet<{ facultyId: number; emailSuffixes: string[] }>(
    `/admin/faculties/${facultyId}/email-suffixes`
  )
}

/**
 * Add email suffix to faculty
 */
export async function addFacultyEmailSuffix(
  facultyId: number,
  suffix: string
): Promise<{ facultyId: number; emailSuffixes: string[]; message: string }> {
  return apiPost<{
    facultyId: number
    emailSuffixes: string[]
    message: string
  }>(`/admin/faculties/${facultyId}/email-suffixes`, { suffix })
}

/**
 * Remove email suffix from faculty
 */
export async function removeFacultyEmailSuffix(
  facultyId: number,
  suffix: string
): Promise<{ facultyId: number; emailSuffixes: string[]; message: string }> {
  const encodedSuffix = encodeURIComponent(suffix)
  return apiDelete<{
    facultyId: number
    emailSuffixes: string[]
    message: string
  }>(`/admin/faculties/${facultyId}/email-suffixes/${encodedSuffix}`)
}

/**
 * Get degrees for admin dashboard (new paginated version)
 */
export async function getAdminDegrees(
  query?: AdminDegreesQuery
): Promise<PaginatedResponse<AdminDegree>> {
  const params = new URLSearchParams()
  if (query?.page) params.set('page', query.page.toString())
  if (query?.limit) params.set('limit', query.limit.toString())
  if (query?.search) params.set('search', query.search)
  if (query?.faculty_id) params.set('faculty_id', query.faculty_id.toString())
  if (query?.type) params.set('type', query.type)
  if (query?.sort_by) params.set('sort_by', query.sort_by)
  if (query?.sort_dir) params.set('sort_dir', query.sort_dir)

  const url = params.toString() ? `/admin/degrees?${params}` : '/admin/degrees'
  return apiGet<PaginatedResponse<AdminDegree>>(url)
}

/**
 * Degree types. Without a faculty: every valid type (for editing). With one:
 * the types that faculty uses (for filtering).
 */
export async function getAdminDegreeTypes(
  facultyId?: number
): Promise<DegreeTypesResponse> {
  const params = new URLSearchParams()
  if (facultyId) params.set('faculty_id', facultyId.toString())

  const url = params.toString()
    ? `/admin/degrees/types?${params}`
    : '/admin/degrees/types'
  return apiGet<DegreeTypesResponse>(url)
}

// Suggestion Types
export interface DegreeSuggestion {
  id: number
  name: string
  acronym: string
}

/**
 * Get degrees for filtering/suggestions (lightweight, no pagination)
 */
export async function getDegreeSuggestions(
  facultyId?: number
): Promise<DegreeSuggestion[]> {
  const params = new URLSearchParams()
  if (facultyId) params.set('faculty_id', facultyId.toString())

  const url = params.toString()
    ? `/admin/suggestions/degrees?${params}`
    : '/admin/suggestions/degrees'
  return apiGet<DegreeSuggestion[]>(url)
}

/**
 * Get detailed degree information
 */
export async function getAdminDegreeDetails(
  degreeId: number
): Promise<AdminDegreeDetail> {
  return apiGet<AdminDegreeDetail>(`/admin/degrees/${degreeId}`)
}

/**
 * Update degree information
 */
export async function updateDegree(
  degreeId: number,
  updates: DegreeUpdateData
): Promise<AdminDegreeDetail> {
  return apiPut<AdminDegreeDetail>(`/admin/degrees/${degreeId}`, updates)
}

/**
 * Generate a semester PDF report for a degree
 * Returns a presigned URL that can be used to download the PDF
 */
export async function generateDegreeReport(
  degreeId: number,
  schoolYear: number,
  curriculumYear?: number,
  terms?: string[]
): Promise<string> {
  const data = await apiPost<{ presignedUrl: string }>(
    '/admin/reports/degree',
    {
      degreeId,
      schoolYear,
      ...(curriculumYear !== undefined ? { curriculumYear } : {}),
      ...(terms && terms.length > 0 ? { terms } : {})
    }
  )
  return data.presignedUrl
}

/**
 * Get course groups for admin dashboard
 */
export async function getAdminCourseGroups(
  query?: AdminCourseGroupsQuery
): Promise<PaginatedResponse<AdminCourseGroup>> {
  const params = new URLSearchParams()
  if (query?.page) params.set('page', query.page.toString())
  if (query?.limit) params.set('limit', query.limit.toString())
  if (query?.search) params.set('search', query.search)
  if (query?.degree_id) params.set('degree_id', query.degree_id.toString())

  const url = params.toString()
    ? `/admin/course-groups?${params}`
    : '/admin/course-groups'
  return apiGet<PaginatedResponse<AdminCourseGroup>>(url)
}

/**
 * Create a new course group
 */
export async function createCourseGroup(
  data: CreateCourseGroupRequest
): Promise<AdminCourseGroup> {
  return apiPost<AdminCourseGroup>('/admin/course-groups', data)
}

/**
 * Update course group information
 */
export async function updateCourseGroup(
  id: number,
  data: UpdateCourseGroupRequest
): Promise<AdminCourseGroup> {
  return apiPut<AdminCourseGroup>(`/admin/course-groups/${id}`, data)
}

/**
 * Delete a course group
 */
export async function deleteCourseGroup(id: number): Promise<void> {
  return apiDelete<void>(`/admin/course-groups/${id}`)
}

/**
 * Get courses for admin dashboard (new paginated version)
 */
export async function getAdminCoursesNew(
  query?: AdminCoursesQuery
): Promise<PaginatedResponse<AdminCourse>> {
  const params = new URLSearchParams()
  if (query?.page) params.set('page', query.page.toString())
  if (query?.limit) params.set('limit', query.limit.toString())
  if (query?.search) params.set('search', query.search)
  if (query?.degree_id) params.set('degree_id', query.degree_id.toString())
  if (query?.faculty_id) params.set('faculty_id', query.faculty_id.toString())
  if (query?.term) params.set('term', query.term)
  if (query?.sort_by) params.set('sort_by', query.sort_by)
  if (query?.sort_dir) params.set('sort_dir', query.sort_dir)

  const url = params.toString() ? `/admin/courses?${params}` : '/admin/courses'
  return apiGet<PaginatedResponse<AdminCourse>>(url)
}

/**
 * Get detailed course information
 */
export async function getAdminCourseDetails(
  courseId: number
): Promise<AdminCourseDetail> {
  return apiGet<AdminCourseDetail>(`/admin/courses/${courseId}`)
}

/**
 * Update course information
 */
export async function updateCourse(
  courseId: number,
  updates: CourseUpdateData
): Promise<AdminCourseDetail> {
  return apiPut<AdminCourseDetail>(`/admin/courses/${courseId}`, updates)
}

/**
 * Get all academic term names (the per-faculty catalog), optionally filtered
 * by faculty. Used to populate the course term filter.
 */
export async function getAllTerms(
  facultyId?: number
): Promise<AllTermsResponse> {
  const params = new URLSearchParams()
  if (facultyId) params.set('faculty_id', facultyId.toString())

  const url = params.toString()
    ? `/admin/courses/terms?${params}`
    : '/admin/courses/terms'
  return apiGet<AllTermsResponse>(url)
}

/**
 * Get feedback for admin dashboard (new version)
 */
export async function getAdminFeedbackNew(
  query?: AdminFeedbackQuery
): Promise<PaginatedResponse<AdminFeedback>> {
  const params = new URLSearchParams()
  if (query?.page) params.set('page', query.page.toString())
  if (query?.limit) params.set('limit', query.limit.toString())
  if (query?.course_id) params.set('course_id', query.course_id.toString())
  if (query?.degree_id) params.set('degree_id', query.degree_id.toString())
  if (query?.faculty_id) params.set('faculty_id', query.faculty_id.toString())
  if (query?.email) params.set('email', query.email)
  if (query?.user_id) params.set('user_id', query.user_id.toString())
  if (query?.approved !== undefined)
    params.set('approved', query.approved.toString())
  if (query?.rating) params.set('rating', query.rating.toString())
  if (query?.workload_rating)
    params.set('workload_rating', query.workload_rating.toString())
  if (query?.has_comment !== undefined)
    params.set('has_comment', query.has_comment.toString())
  if (query?.school_year)
    params.set('school_year', query.school_year.toString())
  if (query?.created_after) params.set('created_after', query.created_after)
  if (query?.reviewed !== undefined)
    params.set('reviewed', query.reviewed.toString())
  if (query?.sort_by) params.set('sort_by', query.sort_by)
  if (query?.sort_dir) params.set('sort_dir', query.sort_dir)

  const url = params.toString()
    ? `/admin/feedback?${params}`
    : '/admin/feedback'
  return apiGet<PaginatedResponse<AdminFeedback>>(url)
}

/**
 * Get detailed feedback information
 */
export async function getAdminFeedbackDetails(
  feedbackId: number
): Promise<AdminFeedbackDetail> {
  return apiGet<AdminFeedbackDetail>(`/admin/feedback/${feedbackId}`)
}

/**
 * Update feedback information
 */
export async function updateFeedback(
  feedbackId: number,
  updates: FeedbackUpdateData
): Promise<{
  id: number
  schoolYear: number | null
  rating: number
  workloadRating: number | null
  comment: string | null
  approved: boolean
  updatedAt: string
  message: string
}> {
  return apiPut<{
    id: number
    schoolYear: number | null
    rating: number
    workloadRating: number | null
    comment: string | null
    approved: boolean
    updatedAt: string
    message: string
  }>(`/admin/feedback/${feedbackId}`, updates)
}

/**
 * Approve feedback
 */
export async function approveFeedback(feedbackId: number): Promise<{
  id: number
  approved: boolean
  approvedAt: string
  message: string
}> {
  return apiPost<{
    id: number
    approved: boolean
    approvedAt: string
    message: string
  }>(`/admin/feedback/${feedbackId}/approved`, {})
}

/**
 * Unapprove feedback
 */
export async function unapproveFeedback(
  feedbackId: number,
  message: string
): Promise<{
  id: number
  approved: boolean
  approvedAt: null
  message: string
}> {
  return apiDelete<{
    id: number
    approved: boolean
    approvedAt: null
    message: string
  }>(`/admin/feedback/${feedbackId}/approved`, { message })
}

/**
 * Update or create feedback analysis
 */
export async function updateFeedbackAnalysis(
  feedbackId: number,
  analysis: FeedbackAnalysisUpdateData
): Promise<{
  feedbackId: number
  analysis: AdminFeedbackAnalysis
  points: number | null
  message: string
}> {
  return apiPut<{
    feedbackId: number
    analysis: AdminFeedbackAnalysis
    points: number | null
    message: string
  }>(`/admin/feedback/${feedbackId}/analysis`, analysis)
}

/**
 * Populate missing feedback analysis records
 * Creates feedbackAnalysis records for all feedbacks that don't have one
 */
export async function populateFeedbackAnalysis(): Promise<{
  created: number
  message: string
}> {
  return apiPost<{
    created: number
    message: string
  }>('/admin/feedback/populate-analysis', {})
}

/**
 * Recalculate points for all feedback using the current formula
 * Creates point entries if they don't exist, updates them if they do
 */
export async function recalculateAllPoints(): Promise<{
  created: number
  updated: number
  unchanged: number
  message: string
}> {
  return apiPost<{
    created: number
    updated: number
    unchanged: number
    message: string
  }>('/admin/feedback/recalculate-points', {})
}

/**
 * Export feedback as CSV blob with filename
 */
export async function exportFeedbackCsv(
  filters?: FeedbackExportFilters
): Promise<{ blob: Blob; filename: string }> {
  return apiPostBlob('/admin/feedback/export', {
    filters: filters ?? {}
  })
}

/**
 * Generate a PDF report for a course
 * Returns a presigned URL that can be used to download the PDF
 */
export async function generateCourseReport(
  courseId: number,
  schoolYear: number
): Promise<string> {
  const data = await apiPost<{ presignedUrl: string }>(
    '/admin/reports/course',
    { courseId, schoolYear }
  )
  return data.presignedUrl
}

// Audio Feedback

export interface AudioFeedbackProcessResult {
  audioId: number
  transcript: string
  comment: string | null
  rating: number | null
  workloadRating: number | null
}

export interface SubmitAudioFeedbackParams {
  audioId: number
  courseId: number
  schoolYear: number
  rating: number
  workloadRating: number
  comment?: string
  email: string
  consentGiven: true
}

/**
 * Upload audio to R2 and run AI extraction. Returns audioId + pre-filled feedback fields.
 */
export async function processAudioFeedback(
  audio: Blob,
  courseId: number
): Promise<AudioFeedbackProcessResult> {
  const form = new FormData()
  form.append('audio', audio, 'recording.webm')
  form.append('courseId', String(courseId))
  return apiPostFormData<AudioFeedbackProcessResult>(
    '/admin/audio-feedback/process',
    form
  )
}

/**
 * Submit the verified in-person feedback linked to the processed audio recording.
 */
export async function submitAudioFeedback(
  params: SubmitAudioFeedbackParams
): Promise<{ feedbackId: number }> {
  return apiPost<{ feedbackId: number }>('/admin/audio-feedback/submit', params)
}

// ---------------------------------------------------------------------------
// AI chat transcripts (admin, read-only)
// ---------------------------------------------------------------------------

export interface AdminChatContext {
  facultyId: number | null
  facultyShortName: string | null
  degreeId: number | null
  degreeAcronym: string | null
  courseId: number | null
  courseAcronym: string | null
  source: string | null
}

export interface AdminChatSummary {
  /** The public uuid, which is also what the student-facing URL uses. */
  id: string
  title: string | null
  language: string | null
  userId: number
  userEmail: string
  userName: string
  context: AdminChatContext
  firstQuestion: string | null
  messageCount: number
  totalCostMicros: number
  helpfulCount: number
  notHelpfulCount: number
  createdAt: string
  lastMessageAt: string | null
  deletedAt: string | null
}

export interface AdminChatsQuery {
  page?: number
  limit?: number
  email?: string
  user_id?: number
  faculty_id?: number
  language?: 'pt' | 'en'
  rating?: 'helpful' | 'not_helpful' | 'none'
  deleted?: boolean
  created_after?: string
  sort?: 'recent' | 'random'
}

export type AdminChatsResponse = PaginatedResponse<AdminChatSummary>

export interface AdminChatEntity {
  type: string
  id: number
  relation: 'mentioned' | 'retrieved' | 'cited' | string
  label: string
}

export interface AdminChatToolCall {
  name: string
  args: unknown
  ms: number
  /** What the tool returned. Missing on answers recorded before 2026-09-25. */
  result?: unknown
  /** True when `result` is the first 16KB of the JSON as a string. */
  resultTruncated?: boolean
  resultBytes?: number
}

export interface AdminChatMessage {
  id: number
  seq: number
  role: 'user' | 'assistant' | 'system' | 'tool' | string
  content: string
  createdAt: string
  model: string | null
  inputTokens: number | null
  outputTokens: number | null
  costMicros: number | null
  latencyMs: number | null
  metadata: {
    toolCalls?: AdminChatToolCall[]
    guardsFired?: string[]
    hitIterationCap?: boolean
    contextTokens?: number
    gap?: { kind: string; [key: string]: unknown } | null
    [key: string]: unknown
  }
  rating: {
    rating: 'helpful' | 'not_helpful' | string
    comment: string | null
    createdAt: string
  } | null
  entities: AdminChatEntity[]
}

export interface AdminChatDetail {
  id: string
  title: string | null
  language: string | null
  userId: number
  userEmail: string
  userName: string
  context: AdminChatContext & {
    facultyName: string | null
    degreeName: string | null
    courseName: string | null
  }
  totals: {
    messageCount: number
    costMicros: number
    inputTokens: number
    outputTokens: number
  }
  createdAt: string
  updatedAt: string
  lastMessageAt: string | null
  deletedAt: string | null
  messages: AdminChatMessage[]
}

export interface AdminChatTotals {
  chats: number
  deletedChats: number
  uniqueUsers: number
  questions: number
  answers: number
  costMicros: number
  helpful: number
  notHelpful: number
}

export interface AdminChatCount {
  key: string
  count: number
}

export interface AdminChatStats {
  days: number
  allTime: AdminChatTotals
  window: AdminChatTotals
  latency: { p50Ms: number | null; p95Ms: number | null }
  quality: {
    guardsFired: number
    hitIterationCap: number
    gaps: AdminChatCount[]
  }
  perDay: {
    date: string
    chats: number
    questions: number
    uniqueUsers: number
    costMicros: number
    notHelpful: number
  }[]
  byLanguage: AdminChatCount[]
  byContextSource: AdminChatCount[]
  topTools: AdminChatCount[]
  topCited: { type: string; id: number; label: string; count: number }[]
  returningUsers: number
}

export async function getAdminChats(
  query?: AdminChatsQuery
): Promise<AdminChatsResponse> {
  const params = new URLSearchParams()
  if (query?.page) params.set('page', query.page.toString())
  if (query?.limit) params.set('limit', query.limit.toString())
  if (query?.email) params.set('email', query.email)
  if (query?.user_id) params.set('user_id', query.user_id.toString())
  if (query?.faculty_id) params.set('faculty_id', query.faculty_id.toString())
  if (query?.language) params.set('language', query.language)
  if (query?.rating) params.set('rating', query.rating)
  if (query?.deleted !== undefined)
    params.set('deleted', query.deleted.toString())
  if (query?.created_after) params.set('created_after', query.created_after)
  if (query?.sort) params.set('sort', query.sort)

  const url = params.toString() ? `/admin/chats?${params}` : '/admin/chats'
  return apiGet<AdminChatsResponse>(url)
}

export async function getAdminChatDetails(
  chatId: string
): Promise<AdminChatDetail> {
  return apiGet<AdminChatDetail>(`/admin/chats/${chatId}`)
}

export async function getAdminChatStats(
  days?: number
): Promise<AdminChatStats> {
  const url = days ? `/admin/chats/stats?days=${days}` : '/admin/chats/stats'
  return apiGet<AdminChatStats>(url)
}
