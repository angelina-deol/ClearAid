/**
 * Screens and their addresses (D58). The route lives in the URL hash (#/history), so reload, the
 * back button and links to a saved session work without a server: a static host only ever serves
 * index.html, and the part after # never reaches it.
 */
export type Route =
  | { name: 'capture' }
  | { name: 'review' }
  | { name: 'history' }
  | { name: 'session'; id: string }
  | { name: 'not-found' }

/** Parses location.hash ("", "#", "#/", "#/history", "#/session/<id>"). */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '').replace(/\/+$/, '')
  if (path === '') return { name: 'capture' }
  if (path === '/review') return { name: 'review' }
  if (path === '/history') return { name: 'history' }
  const match = /^\/session\/([^/]+)$/.exec(path)
  if (match) {
    try {
      return { name: 'session', id: decodeURIComponent(match[1]) }
    } catch {
      // Malformed percent-encoding.
      return { name: 'not-found' }
    }
  }
  return { name: 'not-found' }
}

export function routeHref(route: Route): string {
  switch (route.name) {
    case 'capture':
    case 'not-found':
      return '#/'
    case 'review':
      return '#/review'
    case 'history':
      return '#/history'
    case 'session':
      return `#/session/${encodeURIComponent(route.id)}`
  }
}
