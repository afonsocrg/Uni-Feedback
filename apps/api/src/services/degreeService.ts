import type { DegreeWithCounts, GetDegreesOptions } from '@types'
import { database, degreeTaughtAt } from '@uni-feedback/db'
import {
  courses,
  degrees,
  faculties,
  facultyDegreesView
} from '@uni-feedback/db/schema'
import { eq, sql } from 'drizzle-orm'
import { CourseFeedbackService } from './courseFeedbackService'

export class DegreeService {
  private env: Env

  constructor(env: Env) {
    this.env = env
  }

  async getDegreesWithCounts(
    options: GetDegreesOptions = {}
  ): Promise<DegreeWithCounts[]> {
    const { facultyId, facultyShortName, onlyWithCourses = true } = options
    const courseFeedbackService = new CourseFeedbackService(this.env)

    // Use the centralized enhanced feedback join logic
    const feedbackJoin = courseFeedbackService.getEnhancedFeedbackJoin()

    const baseQuery = database()
      .select({
        id: degrees.id,
        externalId: degrees.externalId,
        type: degrees.type,
        name: degrees.name,
        acronym: degrees.acronym,
        courseCount: sql<number>`COALESCE(count(distinct ${courses.id}), 0)`.as(
          'course_count'
        ),
        feedbackCount:
          sql<number>`COALESCE(count(distinct ${feedbackJoin.table.id}), 0)`.as(
            'feedback_count'
          )
      })
      .from(degrees)
      .leftJoin(courses, eq(courses.degreeId, degrees.id))
      .leftJoin(feedbackJoin.table, feedbackJoin.condition)
      .$dynamic()

    // Filter by faculty ID if provided
    const withFacultyFilter = facultyId
      ? baseQuery.where(degreeTaughtAt(facultyId))
      : baseQuery

    // Filter by faculty short name if provided
    const withShortNameFilter = facultyShortName
      ? withFacultyFilter
          .innerJoin(
            facultyDegreesView,
            eq(facultyDegreesView.degreeId, degrees.id)
          )
          .innerJoin(faculties, eq(faculties.id, facultyDegreesView.facultyId))
          .where(eq(faculties.shortName, facultyShortName))
      : withFacultyFilter

    // Apply grouping for aggregations
    const withGroupBy = withShortNameFilter.groupBy(degrees.id)

    // If onlyWithCourses is true, filter out degrees without courses
    const finalQuery = onlyWithCourses
      ? withGroupBy.having(sql`count(distinct ${courses.id}) > 0`)
      : withGroupBy

    const result = await finalQuery

    return result as DegreeWithCounts[]
  }
}
