import { requireAuth } from '@middleware'
import { R2Service } from '@services'
import { perks } from '@uni-feedback/db'
import { OpenAPIRoute } from 'chanfana'
import type { Context } from 'hono'
import { z } from 'zod'
import { NotFoundError } from '../utils'

/** How long the image's presigned URL works: long enough to load and save it. */
const IMAGE_URL_SECONDS = 5 * 60

/**
 * A partner_shared promotion's image (a voucher picture), for the student who
 * claimed it only (P8): redirects to a short-lived presigned URL of
 * `perks/<shared_image_key>` in the private bucket. Anyone else, a revoked
 * claim, or a claim without an image: 404.
 */
export class GetClaimImage extends OpenAPIRoute {
  schema = {
    tags: ['Perks'],
    summary: "A claim's shared image",
    request: {
      params: z.object({ id: z.coerce.number().int().positive() })
    },
    responses: {
      '302': { description: 'Redirect to the image' },
      '401': { description: 'Not authenticated' },
      '404': { description: 'No image for this student and claim' }
    }
  }

  async handle(c: Context) {
    const { user } = await requireAuth(c)
    const { params } = await this.getValidatedData<typeof this.schema>()

    const key = await perks.getClaimImageKey(user.id, params.id)
    if (!key) throw new NotFoundError('Image not found')

    const url = await new R2Service(c.env).getPresignedUrl(
      `perks/${key}`,
      IMAGE_URL_SECONDS
    )
    return new Response(null, {
      status: 302,
      headers: { Location: url, 'Cache-Control': 'private, no-store' }
    })
  }
}
