import React from 'react';
import ReactDOM from 'react-dom/client';

import '@fontsource/press-start-2p/400.css';
import '@fontsource/vt323/400.css';

const root = document.getElementById('root');
if (!root) throw new Error('Bozo: #root is missing from index.html');

/**
 * One bundle, two windows. Which app renders is decided by the Tauri window
 * label, so the pet and the chat share the sprite player, the settings store
 * and the event bridge without a second build.
 */
async function windowLabel(): Promise<string> {
  // Dev affordance: `?window=chat` renders the panel in a plain browser tab,
  // where it can be inspected without the transparent native window.
  if (import.meta.env.DEV) {
    const override = new URLSearchParams(location.search).get('window');
    if (override) return override;
  }
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    return getCurrentWindow().label;
  } catch {
    // Outside Tauri, show the pet: it is the one that works in a browser tab.
    return 'pet';
  }
}

const label = await windowLabel();

if (label === 'menu') {
  await import('./menu/menu.css');
  const { default: MenuApp } = await import('./menu/MenuApp.tsx');
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <MenuApp />
    </React.StrictMode>,
  );
} else if (label === 'settings') {
  await import('./settings/settings.css');
  const { default: SettingsApp } = await import('./settings/SettingsApp.tsx');
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <SettingsApp />
    </React.StrictMode>,
  );
} else if (label === 'chat') {
  await import('./chat/chat.css');
  const { default: ChatApp } = await import('./chat/ChatApp.tsx');
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <ChatApp />
    </React.StrictMode>,
  );
} else {
  await import('./styles.css');
  const { default: PetApp } = await import('./PetApp.tsx');
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <PetApp />
    </React.StrictMode>,
  );
}
