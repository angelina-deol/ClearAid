import { useSyncExternalStore } from 'react'
import { parseRoute, routeHref, type Route } from '../app/routes.ts'

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

const getHash = () => window.location.hash

/** The current route, re-rendering when the hash changes (links, back/forward, navigate()). */
export function useHashRoute(): Route {
  // useSyncExternalStore reads browser state without copying it into React state, so the route
  // can never disagree with the address bar.
  const hash = useSyncExternalStore(subscribe, getHash)
  return parseRoute(hash)
}

/**
 * Goes to a route. `replace` swaps the current history entry, so Back skips it (used after saving
 * or deleting, where the old address no longer makes sense). Both forms fire `hashchange`.
 */
export function navigate(route: Route, options: { replace?: boolean } = {}): void {
  const href = routeHref(route)
  if (options.replace) window.location.replace(href)
  else window.location.hash = href
}
