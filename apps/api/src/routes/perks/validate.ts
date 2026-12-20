import { perks } from '@uni-feedback/db'
import { OpenAPIRoute } from 'chanfana'
import type { Context } from 'hono'
import { z } from 'zod'
import { checkValidationRateLimit } from './rateLimit'

/**
 * The partner's validation page (perks D35, D38): public, no cookie. The
 * link's secret travels in the body, never the URL. Every answer is a 200
 * with a `result`; a bad link, a revoked link, an unknown code and another
 * partner's code all answer the same `{ result: 'invalid' }`.
 */
const body = z.object({
  secret: z.string().max(200),
  code: z.string().max(40)
})

/** What the page may see: the decision without our internal ids. */
function publicAnswer(answer: perks.RedeemCheck) {
  const { redeemerId: _redeemerId, ...rest } = answer
  return rest
}

/** One greppable line per failed attempt (C9). Never the code typed. */
function logFailure(
  step: 'check' | 'confirm',
  answer: perks.RedeemCheck
): void {
  if (answer.result === 'valid') return
  console.info(
    `[perks] check_failed redeemer=${answer.redeemerId ?? 'none'} reason=${answer.result} step=${step}`
  )
}

const responses = {
  '200': { description: 'The answer for this code' },
  '400': { description: 'Malformed body' },
  '429': { description: 'Too many attempts' }
}

export class CheckPerkCode extends OpenAPIRoute {
  schema = {
    tags: ['Perks'],
    summary: 'Check a perk code (partner validation page)',
    request: { body: { content: { 'application/json': { schema: body } } } },
    responses
  }

  async handle(c: Context) {
    const { body: input } = await this.getValidatedData<typeof this.schema>()
    checkValidationRateLimit(c, input.secret)
    const answer = await perks.checkCode(input.secret, input.code)
    logFailure('check', answer)
    return Response.json(publicAnswer(answer))
  }
}

export class ConfirmPerkCode extends OpenAPIRoute {
  schema = {
    tags: ['Perks'],
    summary: 'Confirm a use of a perk code (partner validation page)',
    request: { body: { content: { 'application/json': { schema: body } } } },
    responses
  }

  async handle(c: Context) {
    const { body: input } = await this.getValidatedData<typeof this.schema>()
    checkValidationRateLimit(c, input.secret)
    const answer = await perks.confirmRedemption(input.secret, input.code)
    logFailure('confirm', answer)
    return Response.json(publicAnswer(answer))
  }
}
