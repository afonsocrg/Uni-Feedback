import { requireAuth } from '@middleware'
import { perks } from '@uni-feedback/db'
import { OpenAPIRoute } from 'chanfana'
import type { Context } from 'hono'
import { z } from 'zod'
import { AppError, ForbiddenError, NotFoundError } from '../utils'

/**
 * "Usar" on a promotion page (perks D57, D73): claims it and answers the
 * student's code card. Pressing it again on a claimed promotion answers the
 * same card, like the first time ("Ver código").
 *
 * Refusals carry a `reason` the page shows: `ended`, `unavailable`,
 * `sold_out` (409), `locked` with `pointsNeeded` (403), `revoked` (403).
 */
export class ClaimPromotion extends OpenAPIRoute {
  schema = {
    tags: ['Perks'],
    summary: 'Claim a promotion',
    description:
      'Claims a promotion for the logged-in student and returns their code card. Idempotent: an existing claim returns the same card.',
    request: {
      params: z.object({ id: z.coerce.number().int().positive() })
    },
    responses: {
      '200': { description: "The student's code card" },
      '401': { description: 'Not authenticated' },
      '403': { description: 'Locked (not enough points) or claim revoked' },
      '404': { description: 'Promotion not found' },
      '409': { description: 'Ended, unavailable or sold out' }
    }
  }

  async handle(c: Context) {
    const { user } = await requireAuth(c)
    const { params } = await this.getValidatedData<typeof this.schema>()

    const result = await perks.claimPromotion(user.id, params.id)
    switch (result.result) {
      case 'claimed': {
        const card = await perks.getCodeCard(user.id, result.claim.id)
        if (!card) throw new NotFoundError('Claim not found')
        return Response.json({ card, isNew: result.isNew })
      }
      case 'not_found':
        throw new NotFoundError('Promotion not found')
      case 'revoked':
        throw new ForbiddenError('Your code for this promotion was revoked', {
          reason: 'revoked'
        })
      case 'locked':
        throw new ForbiddenError('Not enough points for this promotion', {
          reason: 'locked',
          pointsNeeded: result.pointsNeeded
        })
      case 'ended':
        throw new AppError('This promotion has ended', 409, { reason: 'ended' })
      case 'sold_out':
        throw new AppError('This promotion is sold out', 409, {
          reason: 'sold_out'
        })
      case 'unavailable':
        throw new AppError('This promotion is not available', 409, {
          reason: 'unavailable'
        })
      case 'login_required':
        // claimPromotion always has a student; kept for exhaustiveness.
        throw new AppError('Not authenticated', 401)
    }
  }
}
