import { database, schema } from '@uni-feedback/db'
import { and, desc, eq, isNotNull, sql } from 'drizzle-orm'
import type { FeedFeedback } from '~/components/feedback/FeedbackFeed'
import type { Lang } from '~/i18n/config'
import { pickName } from '~/utils/localizedContent'

/** The reviews under "Feedback dos alunos" on the degree and faculty pages */
const MAX_REVIEWS = 20

/** The latest approved reviews with a comment, on the faculty's own courses. */
export async function loadFacultyFeedback(
  facultyId: number,
  lang: Lang
): Promise<FeedFeedback[]> {
  const { feedback, courses, degrees, faculties } = schema
  const rows = await database()
    .select({
      id: feedback.id,
      courseId: feedback.courseId,
      rating: feedback.rating,
      workloadRating: feedback.workloadRating,
      comment: feedback.comment,
      createdAt: feedback.createdAt,
      courseName: courses.name,
      courseNameEn: courses.nameEn,
      shortName: faculties.shortName
    })
    .from(feedback)
    .innerJoin(courses, eq(courses.id, feedback.courseId))
    .innerJoin(degrees, eq(degrees.id, courses.degreeId))
    .innerJoin(faculties, eq(faculties.id, degrees.facultyId))
    .where(
      and(
        eq(degrees.facultyId, facultyId),
        isNotNull(feedback.approvedAt),
        sql`trim(${feedback.comment}) <> ''`
      )
    )
    .orderBy(desc(feedback.createdAt), desc(feedback.id))
    .limit(MAX_REVIEWS)

  return rows.map(({ courseName, courseNameEn, shortName, ...review }) => ({
    ...review,
    course: {
      name: pickName(lang, courseName, courseNameEn).value,
      degree: { faculty: { shortName } }
    }
  }))
}

/**
 * The latest approved reviews with a comment, on the degree's courses.
 *
 * Like the course page, a course counts the reviews of its `identical` courses
 * in other degrees: at FCUL nearly all of a degree's reviews come that way. Two
 * of the degree's courses can be identical to each other, so each review shows
 * once, on the course it was written on when that is one of them.
 *
 * Goes from the courses to their reviews on purpose: joining every review
 * with an "own course OR identical course" condition checks each review against each
 * course.
 */
export async function loadDegreeFeedback(
  degreeId: number,
  lang: Lang
): Promise<FeedFeedback[]> {
  const rows = await database().execute<Record<string, unknown>>(sql`
    WITH links AS (
      SELECT id AS course_id, id AS review_course_id
      FROM courses WHERE degree_id = ${degreeId}
      UNION ALL
      SELECT r.source_course_id, r.target_course_id
      FROM course_relationships r
      JOIN courses c ON c.id = r.source_course_id
      WHERE c.degree_id = ${degreeId} AND r.relationship_type = 'identical'
    ),
    reviews AS (
      SELECT DISTINCT ON (f.id) f.id, links.course_id, f.rating,
        f.workload_rating, f.comment, f.created_at
      FROM links
      JOIN feedback f ON f.course_id = links.review_course_id
      WHERE f.approved_at IS NOT NULL AND trim(f.comment) <> ''
      ORDER BY f.id, links.course_id <> f.course_id, links.course_id
    )
    SELECT reviews.*, c.name, c.name_en, fac.short_name
    FROM reviews
    JOIN courses c ON c.id = reviews.course_id
    JOIN degrees d ON d.id = c.degree_id
    JOIN faculties fac ON fac.id = d.faculty_id
    ORDER BY reviews.created_at DESC NULLS LAST, reviews.id DESC
    LIMIT ${MAX_REVIEWS}
  `)

  return rows.map((r) => ({
    id: Number(r.id),
    courseId: Number(r.course_id),
    rating: Number(r.rating),
    workloadRating:
      r.workload_rating === null ? null : Number(r.workload_rating),
    comment: r.comment as string,
    createdAt: r.created_at ? new Date(r.created_at as string | Date) : null,
    course: {
      name: pickName(lang, String(r.name), r.name_en as string | null).value,
      degree: { faculty: { shortName: String(r.short_name) } }
    }
  }))
}
