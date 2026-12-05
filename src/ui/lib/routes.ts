export type Route = { name: 'home' } | { name: 'project'; id: string };

export function parseHash(hash: string): Route {
  const m = /^#\/project\/([^/?#]+)/.exec(hash);
  return m?.[1] ? { name: 'project', id: decodeURIComponent(m[1]) } : { name: 'home' };
}

export function routeHash(route: Route): string {
  return route.name === 'project' ? `#/project/${encodeURIComponent(route.id)}` : '#/';
}
