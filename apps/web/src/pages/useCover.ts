import { useEffect, useState } from 'react';
import { api, snapshotUrl } from '../api/client.js';

export interface CoverShot {
  frame: string;
  url: string;
}

const MAX_SHOTS = 3;

/** Ảnh bìa của card: frame bìa (hoặc màn đầu tiên) rồi hai màn tiếp theo, lấy từ ảnh chụp theo theme đầu của project. */
export function useCover(workspace: string, project: string, coverFrame: string | undefined, enabled: boolean, version: string): CoverShot[] | null {
  const [shots, setShots] = useState<CoverShot[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    api.getCanvas(workspace, project).then(
      (canvas) => {
        if (cancelled) return;
        const frames = canvas.pages.flatMap((page) => page.frames).filter((frame) => frame.kind === 'screen' && frame.version);
        const first = frames.find((frame) => frame.id === coverFrame) ?? frames[0];
        const picked = first ? [first, ...frames.filter((frame) => frame !== first)].slice(0, MAX_SHOTS) : [];
        setShots(picked.map((frame) => ({ frame: frame.id, url: snapshotUrl(workspace, project, frame.id, frame.version as string, canvas.theme) })));
      },
      () => !cancelled && setShots([]),
    );
    return () => {
      cancelled = true;
    };
  }, [workspace, project, coverFrame, enabled, version]);
  return shots;
}
