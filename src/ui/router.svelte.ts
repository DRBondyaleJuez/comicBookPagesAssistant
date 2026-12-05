import { parseHash, routeHash, type Route } from './lib/routes';

export type { Route };

/** Tiny hash router: #/ is the home screen, #/project/:id the editor. */
class Router {
  route = $state<Route>(parseHash(location.hash));

  constructor() {
    window.addEventListener('hashchange', () => (this.route = parseHash(location.hash)));
  }

  go(route: Route) {
    location.hash = routeHash(route);
  }
}

export const router = new Router();
