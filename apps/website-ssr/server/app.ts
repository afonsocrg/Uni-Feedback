import { createRequestHandler } from '@react-router/express'
import { drizzle } from 'drizzle-orm/postgres-js'
import express from 'express'
import postgres from 'postgres'
import 'react-router'

import { DatabaseContext, schema } from '@uni-feedback/db'
import { edgeCacheControl } from './edgeCache'

declare module 'react-router' {
  interface AppLoadContext {
    VALUE_FROM_EXPRESS: string
  }
}

export const app = express()

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required')

export const client = postgres(process.env.DATABASE_URL, {
  max: 10, // Maximum pool size
  idle_timeout: 20, // Close idle connections after 20 seconds
  connect_timeout: 10 // Connection timeout in seconds
})
const db = drizzle(client, { schema })
app.use((_, __, next) => DatabaseContext.run(db, next))

// Decide Cache-Control at the moment the headers go out, when the status and
// any Set-Cookie are known. See edgeCache.ts.
app.use((req, res, next) => {
  const writeHead = res.writeHead
  res.writeHead = function (this: typeof res, ...args: unknown[]) {
    const status = typeof args[0] === 'number' ? args[0] : res.statusCode
    const value = edgeCacheControl({
      method: req.method,
      path: req.path,
      cookie: req.headers.cookie,
      status,
      hasCacheControl: res.hasHeader('Cache-Control'),
      setsCookie: res.hasHeader('Set-Cookie')
    })
    if (value) res.setHeader('Cache-Control', value)
    return (writeHead as (...a: unknown[]) => typeof res).apply(this, args)
  } as typeof res.writeHead
  next()
})

app.use(
  createRequestHandler({
    build: () => import('virtual:react-router/server-build'),
    getLoadContext() {
      return {
        VALUE_FROM_EXPRESS: 'Hello from Express'
      }
    }
  })
)
