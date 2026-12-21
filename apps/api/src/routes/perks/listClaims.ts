import { requireAuth } from '@middleware'
import { perks } from '@uni-feedback/db'
import { OpenAPIRoute } from 'chanfana'
import type { Context } from 'hono'

/**
 * "Os meus códigos" on the profile (perks D51): the student's code cards,
 * newest first, without revoked ones (D46). An API read and not a loader, like
 * the rest of the profile: the api-client renews an expired session.
 */
export class ListPerkClaims extends OpenAPIRoute {
  schema = {
    tags: ['Perks'],
    summary: "The logged-in student's codes",
    responses: {
      '200': { description: 'Their code cards, newest first' },
      '401': { description: 'Not authenticated' }
    }
  }

  async handle(c: Context) {
    const { user } = await requireAuth(c)
    return Response.json({ claims: await perks.getStudentClaims(user.id) })
  }
}
