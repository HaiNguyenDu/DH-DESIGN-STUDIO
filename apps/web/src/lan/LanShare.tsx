import { Share2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { vi } from '../i18n/vi.js';
import { LanDialog } from './LanDialog.js';
import { LanIndicator } from './LanIndicator.js';
import { useLanSession } from './useLanSession.js';

interface LanShareProps {
  workspace: string;
  project: string;
  projectName: string;
}

/** Top bar controls for LAN viewing: the LAN indicator while it is on, the Share button and the LAN dialog. */
export function LanShare({ workspace, project, projectName }: LanShareProps) {
  const session = useLanSession(workspace, project);
  const [open, setOpen] = useState(false);
  const shareRef = useRef<HTMLButtonElement>(null);
  const { state, remaining } = session;

  return (
    <>
      {state?.enabled && remaining !== null && <LanIndicator remaining={remaining} onOpen={() => setOpen(true)} />}
      <button ref={shareRef} className="btn btn--secondary btn--sm" type="button" onClick={() => setOpen(true)}>
        <Share2 className="icon" aria-hidden />
        {vi.lan.share}
      </button>
      <LanDialog open={open} onOpenChange={setOpen} session={session} projectName={projectName} returnFocusRef={shareRef} />
    </>
  );
}
