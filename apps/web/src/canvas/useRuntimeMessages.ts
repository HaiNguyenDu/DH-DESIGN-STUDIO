import { useEffect, useRef, type RefObject } from 'react';
import { acceptRuntimeMessage, type RuntimeMessage } from '@studio/contract/runtime-messages';

/** Nghe tin của runtime trong một iframe; chỉ tin qua hàm kiểm tin (origin, source, version) mới tới `onMessage`. */
export function useRuntimeMessages(iframe: RefObject<HTMLIFrameElement | null>, origin: string, onMessage: (message: RuntimeMessage) => void): void {
  const latest = useRef(onMessage);
  latest.current = onMessage;
  useEffect(() => {
    const listener = (event: MessageEvent) => {
      const message = acceptRuntimeMessage(event, { origin, contentWindow: iframe.current?.contentWindow });
      if (message) latest.current(message);
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [iframe, origin]);
}
