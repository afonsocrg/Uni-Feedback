// @ts-nocheck: imports the .ts source directly for node --experimental-strip-types
// Run: node --experimental-strip-types --test server/edgeCache.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  edgeCacheControl,
  isPublicPath,
  PRIVATE_CACHE_CONTROL,
  PUBLIC_CACHE_CONTROL
} from './edgeCache.ts'

const base = {
  method: 'GET',
  path: '/ist/lee',
  cookie: undefined,
  status: 200,
  hasCacheControl: false,
  setsCookie: false
}

test('public pages are cacheable for logged-out visitors', () => {
  for (const path of [
    '/',
    '/en',
    '/ist',
    '/ist/lee',
    '/ist/lee/cadeiras',
    '/en/ist/lee/courses',
    '/cadeiras/57',
    '/en/courses/57',
    '/ist.data',
    '/unis/ulisboa',
    '/nova-sbe/candidaturas',
    '/giveaway'
  ]) {
    assert.equal(isPublicPath(path), true, path)
    assert.equal(edgeCacheControl({ ...base, path }), PUBLIC_CACHE_CONTROL)
  }
})

test('personal and app pages are never cached', () => {
  for (const path of [
    '/login',
    '/login/abc',
    '/en/login',
    '/chat',
    '/chat/123',
    '/perfil',
    '/en/profile/feedback',
    '/pontos',
    '/feedback/novo',
    '/en/feedback/12/edit',
    '/cadeiras/57/feedback',
    '/en/courses/57/feedback',
    '/cadeiras/57/feedback.data',
    '/cancelar-subscricao',
    '/design'
  ]) {
    assert.equal(isPublicPath(path), false, path)
    assert.equal(edgeCacheControl({ ...base, path }), PRIVATE_CACHE_CONTROL)
  }
})

test('logged-in requests are never cached', () => {
  assert.equal(
    edgeCacheControl({
      ...base,
      cookie: 'uf-theme=dark; uni-feedback-auth-access=xyz'
    }),
    PRIVATE_CACHE_CONTROL
  )
})

test('the theme cookie alone does not prevent caching', () => {
  assert.equal(
    edgeCacheControl({ ...base, cookie: 'uf-theme=dark; ph_x=1' }),
    PUBLIC_CACHE_CONTROL
  )
})

test('errors, redirects, cookies and non-GET are private', () => {
  assert.equal(
    edgeCacheControl({ ...base, status: 404 }),
    PRIVATE_CACHE_CONTROL
  )
  assert.equal(
    edgeCacheControl({ ...base, status: 301 }),
    PRIVATE_CACHE_CONTROL
  )
  assert.equal(
    edgeCacheControl({ ...base, status: 500 }),
    PRIVATE_CACHE_CONTROL
  )
  assert.equal(
    edgeCacheControl({ ...base, setsCookie: true }),
    PRIVATE_CACHE_CONTROL
  )
  assert.equal(
    edgeCacheControl({ ...base, method: 'POST' }),
    PRIVATE_CACHE_CONTROL
  )
})

test("a route's own Cache-Control wins", () => {
  assert.equal(edgeCacheControl({ ...base, hasCacheControl: true }), null)
})
