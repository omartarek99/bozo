/**
 * Actions the menu asks Bozo to perform.
 *
 * The menu is its own window, so it cannot touch the pet window's state
 * machine directly. It broadcasts instead, and the pet window turns the
 * request into a machine event — the same pattern the chat stream already
 * uses, so there is one way for windows to talk to Bozo rather than two.
 */

import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export const PET_ACTION_EVENT = 'bozo://pet/action';

/** What the menu can ask for. */
export type PetAction = 'dance' | 'sleep' | 'wave' | 'jump';

export async function emitPetAction(action: PetAction): Promise<void> {
  const { emit } = await import('@tauri-apps/api/event');
  await emit(PET_ACTION_EVENT, action);
}

export const onPetAction = (handler: (action: PetAction) => void): Promise<UnlistenFn> =>
  listen<PetAction>(PET_ACTION_EVENT, (event) => handler(event.payload));
