import { describe, expect, it } from 'vitest'
import { parseRoute, routeHref, type Route } from '../../src/app/routes.ts'

describe('parseRoute', () => {
  it('maps an empty hash to the capture screen', () => {
    for (const hash of ['', '#', '#/', '#//']) expect(parseRoute(hash)).toEqual({ name: 'capture' })
  })

  it('parses the fixed screens, with or without a trailing slash', () => {
    expect(parseRoute('#/review')).toEqual({ name: 'review' })
    expect(parseRoute('#/history')).toEqual({ name: 'history' })
    expect(parseRoute('#/history/')).toEqual({ name: 'history' })
  })

  it('parses a session id', () => {
    expect(parseRoute('#/session/0b9c2f1e-aaaa-4bbb-8ccc-123456789abc')).toEqual({
      name: 'session',
      id: '0b9c2f1e-aaaa-4bbb-8ccc-123456789abc',
    })
  })

  it('treats unknown paths, missing ids and malformed encoding as not found', () => {
    for (const hash of ['#/settings', '#/session', '#/session/', '#/session/a/b', '#/session/%E0%A4%A', 'history']) {
      expect(parseRoute(hash)).toEqual({ name: 'not-found' })
    }
  })
})

describe('routeHref', () => {
  it('round-trips every route through parseRoute', () => {
    const routes: Route[] = [{ name: 'capture' }, { name: 'review' }, { name: 'history' }, { name: 'session', id: 'a b/c?d#e' }]
    for (const route of routes) expect(parseRoute(routeHref(route))).toEqual(route)
  })
})
