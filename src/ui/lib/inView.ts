/**
 * `use:nearView={(near) => ...}`: calls back once an element comes within a
 * screen of the viewport. One shared IntersectionObserver serves every
 * element, so long lists (300 page thumbnails) stay cheap: items off screen
 * draw nothing until scrolled to.
 */
type Callback = () => void;

let observer: IntersectionObserver | null = null;
const callbacks = new WeakMap<Element, Callback>();

function shared(): IntersectionObserver {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        callbacks.get(entry.target)?.();
        callbacks.delete(entry.target);
        observer?.unobserve(entry.target);
      }
    },
    { rootMargin: '100% 0px' },
  );
  return observer;
}

export function nearView(node: Element, onNear: Callback) {
  if (typeof IntersectionObserver === 'undefined') {
    onNear();
    return {};
  }
  callbacks.set(node, onNear);
  shared().observe(node);
  return {
    destroy() {
      callbacks.delete(node);
      observer?.unobserve(node);
    },
  };
}
