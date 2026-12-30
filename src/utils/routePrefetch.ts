// Doherty Threshold (< 400ms) route chunk prefetching on link hover / focus.
// Vite deduplicates dynamic imports automatically, so repeated calls are free.

const prefetchedPaths = new Set<string>();

const ROUTE_LOADERS: Record<string, () => Promise<unknown>> = {
  '/': () => import('../pages/Dashboard'),
  '/calendar': () => import('../pages/Calendar'),
  '/experiments': () => import('../pages/ExperimentTypes'),
  '/notebook': () => import('../pages/Notebook'),
  '/notebook/documents': () => import('../pages/Notebook'),
  '/notebook/papereditor': () => import('../pages/Notebook'),
  '/analysis': () => import('../pages/Analysis'),
  '/literature': () => import('../pages/Literature'),
  '/milestones': () => import('../pages/Milestones'),
  '/inventory': () => import('../pages/Inventory'),
  '/routines': () => import('../pages/Routines'),
  '/teams': () => import('../pages/Teams'),
  '/polls': () => import('../pages/Polls'),
  '/settings': () => import('../pages/Settings'),
};

export function prefetchRoute(path: string): void {
  const cleanPath = path.split('?')[0] || '/';
  if (prefetchedPaths.has(cleanPath)) return;

  const loader =
    ROUTE_LOADERS[cleanPath] ||
    Object.entries(ROUTE_LOADERS).find(
      ([prefix]) => prefix !== '/' && cleanPath.startsWith(prefix)
    )?.[1];

  if (!loader) return;
  prefetchedPaths.add(cleanPath);
  loader().catch(() => {
    prefetchedPaths.delete(cleanPath);
  });
}
