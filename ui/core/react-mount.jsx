import { createRoot } from 'react-dom/client';

const roots = new WeakMap();

/**
 * Mounts or updates a React 19 element inside a host DOM container,
 * reusing the existing React root for incremental updates.
 */
export function mountReact(container, element) {
  if (!container) return null;
  let root = roots.get(container);
  if (!root) {
    root = createRoot(container);
    roots.set(container, root);
  }
  root.render(element);
  return () => unmountReact(container);
}

export function unmountReact(container) {
  const root = container && roots.get(container);
  if (!root) return;
  root.unmount();
  roots.delete(container);
}
