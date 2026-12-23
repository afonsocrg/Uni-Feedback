import { and, eq, inArray, isNotNull, or } from 'drizzle-orm'
import { database } from '../context'
import { courseRelationships, feedback } from '../schema'

/**
 * Get all course IDs that should be included when fetching feedback for a given course.
 * This includes the original course ID plus any related course IDs based on course relationships.
 */
export function getRelatedCourseIdsSubquery(courseId: number) {
  return database()
    .select({ courseId: courseRelationships.targetCourseId })
    .from(courseRelationships)
    .where(
      and(
        eq(courseRelationships.sourceCourseId, courseId),
        eq(courseRelationships.relationshipType, 'identical')
      )
    )
}

/**
 * Get the base WHERE condition for feedback queries that includes related courses.
 * This centralizes the logic for filtering feedback from the original course + related courses.
 */
export function getFeedbackWhereCondition(courseId: number) {
  const relatedCourseIds = getRelatedCourseIdsSubquery(courseId)

  return and(
    isNotNull(feedback.approvedAt),
    or(
      eq(feedback.courseId, courseId),
      inArray(feedback.courseId, relatedCourseIds)
    )
  )
}
