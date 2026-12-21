import { getAllowedOrigins } from '@config'
import { fromHono } from 'chanfana'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { router as adminRouter } from './admin/router'
import { router as authRouter } from './auth/router'
import {
  ClearChatMessageRating,
  DeleteChat,
  GetChat,
  ListChats,
  RateChatMessage,
  RequestChatAccess,
  SendChatMessage,
  StartChat
} from './chat'
import {
  SearchCourses,
  SubmitCorrectionRequest,
  SubmitFeedback
} from './courses'
import { SearchDegrees } from './degrees'
import { router as emailRouter } from './email/router'
import { GetFaculties, GetFacultyDegrees, SearchFaculties } from './faculties'
import {
  AddHelpfulVote,
  CategorizeFeedback,
  DeleteFeedback,
  EditFeedback,
  GetFeedbackForEdit,
  RemoveHelpfulVote,
  ReportFeedback
} from './feedback'
import {
  CheckPerkCode,
  ClaimPromotion,
  ConfirmPerkCode,
  GetClaimImage,
  ListPerkClaims
} from './perks'
import { router as profileRouter } from './profile/router'
import { AppError, NotFoundError, handleError } from './utils'

const app = new Hono()

// Error handling middleware - handles all errors including from chanfana routes
app.onError((err, c) => {
  if (err instanceof AppError) {
    console.log(
      `[${err.statusCode}] ${c.req.method} ${c.req.path} — ${err.message}`
    )
  } else {
    console.error('Unexpected error caught by Hono middleware:', err)
  }
  return handleError(err)
})

app.use(
  '*',
  cors({
    origin: getAllowedOrigins(),
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
  })
)

const isDev = process.env.NODE_ENV !== 'production'

export { app }

export const router = fromHono(app, {
  docs_url: isDev ? '/docs' : null,
  openapi_url: isDev ? '/openapi.json' : null,
  passthroughErrors: true // Let errors propagate to Hono's onError handler
})

// ---------------------------------------------------------
// Health check
// ---------------------------------------------------------
router.get('/health', () =>
  Response.json({ status: 'ok', timestamp: new Date().toISOString() })
)

// ---------------------------------------------------------
// Public routes
// ---------------------------------------------------------
router.get('/faculties', GetFaculties)
router.get('/faculties/search', SearchFaculties)
router.get('/faculties/:facultyId/degrees', GetFacultyDegrees)

router.get('/courses/search', SearchCourses)
router.get('/degrees/search', SearchDegrees)
router.post('/courses/:id/feedback', SubmitFeedback)
router.post('/courses/:id/correction-requests', SubmitCorrectionRequest)

router.post('/feedback/categorize-preview', CategorizeFeedback)
router.get('/feedback/:id/edit', GetFeedbackForEdit)
router.put('/feedback/:id', EditFeedback)
router.delete('/feedback/:id', DeleteFeedback)
router.post('/feedback/:id/helpful', AddHelpfulVote)
router.delete('/feedback/:id/helpful', RemoveHelpfulVote)
router.post('/feedback/:id/report', ReportFeedback)

// Perks: writes, the private image and the profile's codes; the perks pages
// read through the shared functions in @uni-feedback/db (perks P9).
router.post('/perks/promotions/:id/claim', ClaimPromotion)
router.get('/perks/claims', ListPerkClaims)
router.get('/perks/claims/:id/image', GetClaimImage)
router.post('/perks/validate/check', CheckPerkCode)
router.post('/perks/validate/confirm', ConfirmPerkCode)

// Chat. Resource routes rather than /auth/*: these are operations on chats,
// which happen to require authentication (see the api-routing-conventions skill).
router.get('/chat', ListChats)
// One call creates the chat and sends its first message. There is deliberately
// no bare "create a chat" endpoint: an empty conversation is not worth storing,
// and every gate has to run before anything is written.
router.post('/chat/messages', StartChat)
router.get('/chat/:id', GetChat)
router.delete('/chat/:id', DeleteChat)
router.post('/chat/:id/messages', SendChatMessage)
router.post('/chat/messages/:id/rating', RateChatMessage)
router.delete('/chat/messages/:id/rating', ClearChatMessageRating)
// Unauthenticated on purpose: this is the door for people who cannot sign up,
// so putting it behind auth would make it unreachable by the people it is for.
router.post('/chat/access-requests', RequestChatAccess)

// ---------------------------------------------------------
// Nested routers
// ---------------------------------------------------------
router.route('/auth', authRouter)
router.route('/profile', profileRouter)
router.route('/admin', adminRouter)
router.route('/email', emailRouter)

// 404 for everything else
router.all('*', () => {
  throw new NotFoundError('Route not found')
})
