import { database, degreeTaughtAt } from '@uni-feedback/db'
import { degrees } from '@uni-feedback/db/schema'
import { OpenAPIRoute } from 'chanfana'
import { asc } from 'drizzle-orm'
import { z } from 'zod'

const DegreeOptionSchema = z.object({
  id: z.number(),
  name: z.string(),
  acronym: z.string()
})

/**
 * What a degree dropdown shows, and nothing else.
 *
 * Public because the feedback form's course browser works signed out, so keep
 * it to names already on the site: no counts, no joins to courses or feedback.
 */
export class GetFacultyDegreeOptions extends OpenAPIRoute {
  schema = {
    tags: ['Faculties'],
    summary: 'Get the degree dropdown options for a faculty',
    description:
      'Returns id, name and acronym of the degrees taught at the faculty, including joint degrees it partners in',
    request: {
      params: z.object({
        facultyId: z.string().transform((val) => parseInt(val, 10))
      })
    },
    responses: {
      '200': {
        description: 'Degree options, by name',
        content: {
          'application/json': {
            schema: DegreeOptionSchema.array()
          }
        }
      }
    }
  }

  async handle() {
    const { params } = await this.getValidatedData<typeof this.schema>()

    const result = await database()
      .select({
        id: degrees.id,
        name: degrees.name,
        acronym: degrees.acronym
      })
      .from(degrees)
      .where(degreeTaughtAt(params.facultyId))
      .orderBy(asc(degrees.name), asc(degrees.id))

    // Degrees change a few times a year: let the browser reuse the answer
    // across page loads, and refresh it in the background after an hour.
    return Response.json(result, {
      headers: {
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400'
      }
    })
  }
}
