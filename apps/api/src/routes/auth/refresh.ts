import { AUTH_CONFIG } from '@config/auth'
import { UnauthorizedError } from '@routes/utils/errorHandling'
import { AuthService } from '@services/authService'
import { setAuthCookies } from '@utils/authCookies'
import { OpenAPIRoute } from 'chanfana'
import type { Context } from 'hono'
import { getCookie } from 'hono/cookie'
import { z } from 'zod'

export class Refresh extends OpenAPIRoute {
  schema = {
    tags: ['Auth'],
    summary: 'Refresh access token',
    responses: {
      '200': {
        description: 'Token refreshed successfully',
        content: {
          'application/json': {
            schema: z.object({
              user: z.object({
                id: z.number(),
                email: z.string(),
                username: z.string(),
                superuser: z.boolean(),
                referralCode: z.string()
              })
            })
          }
        }
      },
      '401': {
        description: 'Invalid refresh token',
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

  async handle(c: Context) {
    const env = c.env as Env
    // Get refresh token from cookie
    const refreshToken = getCookie(c, `${AUTH_CONFIG.COOKIE_NAME}-refresh`)

    if (!refreshToken) {
      throw new UnauthorizedError('No refresh token provided')
    }

    // Refresh the session
    const authService = new AuthService(env)
    const result = await authService.refreshSession(refreshToken)
    if (!result) {
      throw new UnauthorizedError('Invalid refresh token')
    }

    const { user } = result
    const response = Response.json({
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        superuser: user.superuser,
        referralCode: user.referralCode
      }
    })

    // A grace hit lost a race to a refresh whose response sets the new
    // cookies. Setting none here keeps this one from overwriting them.
    if (result.kind === 'rotated') {
      setAuthCookies(response, result.session)
    }

    return response
  }
}
