import { database } from '@uni-feedback/db'
import { DEGREE_TYPES, degrees, faculties } from '@uni-feedback/db/schema'
import { OpenAPIRoute } from 'chanfana'
import { and, asc, count, eq, or, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'

// Allow-list of sortable columns. Each value maps to an expression explicitly
// so nothing from the query string is ever interpolated into SQL.
const DegreeSortBySchema = z.enum([
  'faculty',
  'type',
  'acronym',
  'name',
  'course_count'
])

const courseCountSql = sql<number>`(
  SELECT COUNT(*)
  FROM courses
  WHERE courses.degree_id = ${degrees.id}
)`

const SORT_COLUMNS = {
  faculty: faculties.shortName,
  type: degrees.type,
  acronym: degrees.acronym,
  name: degrees.name,
  course_count: courseCountSql
} as const

const DegreesQuerySchema = z.object({
  page: z
    .string()
    .optional()
    .transform((val) => parseInt(val || '1', 10)),
  limit: z
    .string()
    .optional()
    .transform((val) => parseInt(val || '20', 10)),
  search: z.string().optional(),
  faculty_id: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : undefined)),
  type: z.enum(DEGREE_TYPES).optional(),
  sort_by: DegreeSortBySchema.optional(),
  sort_dir: z.enum(['asc', 'desc']).optional()
})

const AdminDegreeSchema = z.object({
  id: z.number(),
  name: z.string(),
  acronym: z.string(),
  type: z.string(),
  facultyId: z.number(),
  facultyName: z.string(),
  facultyShortName: z.string(),
  courseCount: z.number(),
  createdAt: z.string()
})

const PaginatedDegreesResponseSchema = z.object({
  data: z.array(AdminDegreeSchema),
  total: z.number(),
  page: z.number(),
  limit: z.number(),
  totalPages: z.number()
})

export class GetDegrees extends OpenAPIRoute {
  schema = {
    tags: ['Admin - Degrees'],
    summary: 'Get paginated degrees with filtering',
    description:
      'Retrieve degrees with pagination, search, and filtering capabilities for admin dashboard',
    request: {
      query: DegreesQuerySchema
    },
    responses: {
      '200': {
        description: 'Degrees retrieved successfully',
        content: {
          'application/json': {
            schema: PaginatedDegreesResponseSchema
          }
        }
      },
      '400': {
        description: 'Invalid query parameters',
        content: {
          'application/json': {
            schema: z.object({
              error: z.string()
            })
          }
        }
      }
    }
  }

  async handle() {
    const { query } = await this.getValidatedData<typeof this.schema>()
    const {
      page,
      limit,
      search,
      faculty_id,
      type,
      sort_by,
      sort_dir = 'asc'
    } = query

    // Build where conditions
    const conditions = []

    if (search) {
      conditions.push(
        or(
          sql`LOWER(${degrees.name}) LIKE ${`%${search.toLowerCase()}%`}`,
          sql`LOWER(${degrees.acronym}) LIKE ${`%${search.toLowerCase()}%`}`
        )
      )
    }

    if (faculty_id) {
      conditions.push(eq(degrees.facultyId, faculty_id))
    }

    if (type) {
      conditions.push(eq(degrees.type, type))
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined

    // Alphabetical by default. With a sort column, ties keep the alphabetical
    // order (and then id) so pagination stays stable.
    const orderBy: SQL[] = []
    if (sort_by) {
      const column = SORT_COLUMNS[sort_by]
      orderBy.push(
        sort_dir === 'asc'
          ? sql`${column} ASC NULLS LAST`
          : sql`${column} DESC NULLS LAST`
      )
    }
    orderBy.push(asc(degrees.name), asc(degrees.id))

    // Get total count
    const totalResult = await database()
      .select({ count: count() })
      .from(degrees)
      .leftJoin(faculties, eq(degrees.facultyId, faculties.id))
      .where(whereClause)

    const total = totalResult[0].count
    const totalPages = Math.ceil(total / limit)
    const offset = (page - 1) * limit

    // Get degrees with course count
    const degreesResult = await database()
      .select({
        id: degrees.id,
        name: degrees.name,
        acronym: degrees.acronym,
        type: degrees.type,
        facultyId: degrees.facultyId,
        facultyName: faculties.name,
        facultyShortName: faculties.shortName,
        createdAt: degrees.createdAt,
        courseCount: courseCountSql
      })
      .from(degrees)
      .leftJoin(faculties, eq(degrees.facultyId, faculties.id))
      .where(whereClause)
      .orderBy(...orderBy)
      .limit(limit)
      .offset(offset)

    const response = {
      data: degreesResult.map((degree) => ({
        ...degree,
        courseCount: Number(degree.courseCount),
        createdAt: degree.createdAt?.toISOString() || ''
      })),
      total,
      page,
      limit,
      totalPages
    }

    return Response.json(response)
  }
}
