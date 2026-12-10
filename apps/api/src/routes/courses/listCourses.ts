import { CourseFeedbackService } from '@services'
import { database, offeringsSubquery } from '@uni-feedback/db'
import {
  courses,
  degrees,
  faculties,
  facultyDegreesView
} from '@uni-feedback/db/schema'
import { OpenAPIRoute } from 'chanfana'
import { and, eq, sql } from 'drizzle-orm'
import type { Context } from 'hono'
import { z } from 'zod'
import { CourseOfferingSchema } from './offeringSchema'

const CourseResponseSchema = z.object({
  id: z.number(),
  name: z.string(),
  acronym: z.string(),
  url: z.string(),
  averageRating: z.number(),
  averageWorkload: z.number().nullable(),
  totalFeedbackCount: z.number(),
  offerings: z.array(CourseOfferingSchema),
  hasMandatoryExam: z.boolean().nullable(),
  lastTaughtYear: z.number().nullable()
})

export class GetCourses extends OpenAPIRoute {
  schema = {
    tags: ['Courses'],
    summary: 'Get all courses with aggregated feedback data',
    description:
      'Returns a list of all courses with their average rating and feedback count',
    request: {
      query: z.object({
        acronym: z.string().optional(),
        degreeId: z.number().optional(),
        faculty: z.string().optional(),
        degree: z.string().optional()
      })
    },
    responses: {
      '200': {
        description: 'List of courses with aggregated feedback data',
        content: {
          'application/json': {
            schema: CourseResponseSchema.array()
          }
        }
      }
    }
  }

  async handle(c: Context) {
    const env = c.env as Env
    const courseFeedbackService = new CourseFeedbackService(env)

    const data = await this.getValidatedData<typeof this.schema>()
    const {
      query: { acronym, degreeId, faculty, degree }
    } = data

    const conditions = []
    if (acronym) {
      conditions.push(sql`lower(${courses.acronym}) = lower(${acronym})`)
    }

    if (degreeId) {
      conditions.push(eq(courses.degreeId, degreeId))
    }

    // Get enhanced feedback join that includes related courses
    const feedbackJoin = courseFeedbackService.getEnhancedFeedbackJoin()

    // Base query with enhanced feedback join
    let baseQuery = database()
      .select({
        id: courses.id,
        name: courses.name,
        acronym: courses.acronym,
        url: courses.url,
        averageRating:
          sql<number>`COALESCE(avg(${feedbackJoin.table.rating}), 0)`.as(
            'average_rating'
          ),
        averageWorkload: sql<
          number | null
        >`COALESCE(avg(${feedbackJoin.table.workloadRating}), 0)`.as(
          'average_workload'
        ),
        totalFeedbackCount:
          sql<number>`COALESCE(count(distinct ${feedbackJoin.table.id}), 0)`.as(
            'total_feedback_count'
          ),
        degreeId: courses.degreeId,
        offerings: offeringsSubquery(),
        hasMandatoryExam: courses.hasMandatoryExam,
        lastTaughtYear: courses.lastTaughtYear
      })
      .from(courses)
      .leftJoin(feedbackJoin.table, feedbackJoin.condition)

    // Add joins for faculty/degree filtering
    if (faculty || degree) {
      baseQuery = baseQuery.innerJoin(degrees, eq(courses.degreeId, degrees.id))

      if (faculty) {
        // A joint degree's courses are listed under every partner too
        baseQuery = baseQuery
          .innerJoin(
            facultyDegreesView,
            eq(facultyDegreesView.degreeId, degrees.id)
          )
          .innerJoin(faculties, eq(faculties.id, facultyDegreesView.facultyId))
        conditions.push(eq(faculties.shortName, faculty))
      }

      if (degree) {
        conditions.push(eq(degrees.acronym, degree))
      }
    }

    const query = baseQuery
      .groupBy(courses.id)
      .where(conditions.length > 0 ? and(...conditions) : undefined)

    const result = await query

    return Response.json(result)
  }
}
