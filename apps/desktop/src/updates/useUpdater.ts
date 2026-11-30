/**
 * Auto-update (§5.7).
 *
 * Releases are signed with a key only the repository owner holds, and the
 * updater refuses anything that does not verify — so a hijacked endpoint
 * cannot push code to anyone running Bozo.
 *
 * `dialog` is off in tauri.conf.json: the spec wants a prompt before
 * installing, and a native message box in the middle of a pixel robot would
 * look like someone else's software. Settings asks instead.
 */

import { useCallback, useEffect, useState } from 'react';

export type UpdateStage =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'none'
  | 'failed';

export interface UpdateInfo {
  version: string;
  notes: string | null;
  date: string | null;
}

export interface UseUpdater {
  stage: UpdateStage;
  update: UpdateInfo | null;
  /** 0..1 while downloading, null when the size is unknown. */
  progress: number | null;
  problem: string | null;
  check: () => void;
  install: () => void;
}

/** Only ever runs inside Tauri; a browser tab has no updater. */
async function updaterApi() {
  const [{ check }, { relaunch }] = await Promise.all([
    import('@tauri-apps/plugin-updater'),
    import('@tauri-apps/plugin-process'),
  ]);
  return { check, relaunch };
}

export function useUpdater(checkOnMount = false): UseUpdater {
  const [stage, setStage] = useState<UpdateStage>('idle');
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // The resolved update object, kept out of state: it is a handle, not data.
  const [handle, setHandle] = useState<{ downloadAndInstall: (cb: (e: unknown) => void) => Promise<void> } | null>(
    null,
  );

  const check = useCallback(() => {
    setStage('checking');
    setProblem(null);
    void (async () => {
      try {
        const { check: doCheck } = await updaterApi();
        const found = await doCheck();
        if (!found) {
          setStage('none');
          setUpdate(null);
          setHandle(null);
          return;
        }
        setUpdate({
          version: found.version,
          notes: found.body ?? null,
          date: found.date ?? null,
        });
        setHandle(found as unknown as typeof handle);
        setStage('available');
      } catch (error) {
        // No network, no release yet, or a signature that did not verify. All
        // of them mean the same thing to the user: not now.
        setProblem(error instanceof Error ? error.message : 'Could not check for updates.');
        setStage('failed');
      }
    })();
  }, []);

  const install = useCallback(() => {
    if (!handle) return;
    setStage('downloading');
    setProgress(null);
    void (async () => {
      try {
        let total = 0;
        let got = 0;
        await handle.downloadAndInstall((event: unknown) => {
          const step = event as {
            event: string;
            data?: { contentLength?: number; chunkLength?: number };
          };
          if (step.event === 'Started') {
            total = step.data?.contentLength ?? 0;
            setProgress(total > 0 ? 0 : null);
          } else if (step.event === 'Progress') {
            got += step.data?.chunkLength ?? 0;
            if (total > 0) setProgress(Math.min(1, got / total));
          } else if (step.event === 'Finished') {
            setProgress(1);
          }
        });
        setStage('ready');
        const { relaunch } = await updaterApi();
        await relaunch();
      } catch (error) {
        setProblem(error instanceof Error ? error.message : 'The update could not be installed.');
        setStage('failed');
      }
    })();
  }, [handle]);

  useEffect(() => {
    if (checkOnMount) check();
  }, [checkOnMount, check]);

  return { stage, update, progress, problem, check, install };
}
