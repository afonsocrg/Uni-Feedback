import type { CourseSearchResponse, SearchCoursesParams } from './types'
import { apiGet, apiPostVoid } from './utils'

export {
  CORRECTION_REQUEST_FIELD_LABELS,
  CORRECTION_REQUEST_FIELDS,
  type CorrectionRequestField
} from '@uni-feedback/db/schema'

export interface SubmitCorrectionRequestData {
  field: string
  notes: string
  currentValue?: string
}

export async function submitCorrectionRequest(
  courseId: number,
  data: SubmitCorrectionRequestData
): Promise<void> {
  await apiPostVoid(`/courses/${courseId}/correction-requests`, data)
}

// Re-export types for convenience
export type { CourseSearchResponse, SearchCoursesParams } from './types'

export async function searchCourses(
  params: SearchCoursesParams
): Promise<CourseSearchResponse> {
  // Validate at least one param exists
  if (!params.q && !params.faculty_id && !params.degree_id) {
    throw new Error('At least one search parameter required')
  }

  const queryString = Object.entries(params)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join('&')

  return apiGet<CourseSearchResponse>(`/courses/search?${queryString}`)
}
