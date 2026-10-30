import { useEffect, useSyncExternalStore } from 'react';
import type { InspectState, InspectStore } from './inspect-store.js';

export const useInspectState = (store: InspectStore): InspectState => useSyncExternalStore(store.subscribe, () => store.state);

const isTyping = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  return !!element && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName));
};

/**
 * Phím của Inspect: giữ ⌥ để đo, mũi tên lên chọn cha, xuống chọn con đầu. Phím trong iframe đến đây qua
 * `keydown` / `keyup` mà canvas dispatch lại từ tin `key` của runtime, nên dùng chung một đường với phím trên trang.
 */
export function useInspectKeys(store: InspectStore, active: boolean): void {
  useEffect(() => {
    store.setActive(active);
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Alt') {
        store.setMeasuring(event.type === 'keydown');
      } else if (event.type === 'keydown' && (event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && !isTyping(event.target)) {
        if (!store.state.selected) return;
        event.preventDefault();
        store.selectRelative(event.key === 'ArrowUp' ? 'parent' : 'child');
      }
    };
    const stopMeasuring = () => store.setMeasuring(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('blur', stopMeasuring);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', stopMeasuring);
    };
  }, [store, active]);
}
