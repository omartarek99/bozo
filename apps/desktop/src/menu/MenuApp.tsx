/**
 * The panel that opens when you click Bozo.
 *
 * A click used to make him jump and say something, and the chat was hidden
 * behind a double-click nobody discovers. This puts the useful things one
 * click away: a box to ask him something, and the handful of actions worth
 * having to hand.
 *
 * Asking from here opens the chat panel with the question already sent, so the
 * answer arrives somewhere it can show sources and be scrolled back through.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { askInChat, closeMenu, openChat, openSettings } from '../lib/chat.ts';
import { setPetVisible } from '../lib/bridge.ts';
import { emitPetAction } from '../lib/petActions.ts';

interface Action {
  id: string;
  label: string;
  hint: string;
  run: () => void | Promise<void>;
}

export default function MenuApp() {
  const [question, setQuestion] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  // The window is built once at startup and shown repeatedly, so focusing on
  // mount would only work the first time. Every time it is brought forward,
  // put the caret back in the box and start from empty.
  useEffect(() => {
    const onFocus = () => {
      setQuestion('');
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    onFocus();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const dismiss = useCallback(() => {
    void closeMenu().catch(() => {});
  }, []);

  // Esc closes, and so does clicking away — a menu that outstays its welcome
  // is worse than no menu.
  //
  // Only dismiss after the menu has actually received focus.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        dismiss();
      }
    };

    let focused = document.hasFocus();
    const onFocus = () => { focused = true; };
    const onBlur = () => {
      if (focused) {
        focused = false;
        dismiss();
      }
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, [dismiss]);

  const ask = useCallback(() => {
    const text = question.trim();
    if (text.length === 0) return;
    setQuestion('');
    void askInChat(text).catch(() => {});
    dismiss();
  }, [question, dismiss]);

  const actions: Action[] = [
    {
      id: 'chat',
      label: 'Open chat',
      hint: 'The full conversation',
      run: () => {
        void openChat().catch(() => {});
        dismiss();
      },
    },
    {
      id: 'dance',
      label: 'Dance',
      hint: 'Have a boogie',
      run: () => {
        void emitPetAction('dance');
        dismiss();
      },
    },
    {
      id: 'nap',
      label: 'Take a nap',
      hint: 'Settle down',
      run: () => {
        void emitPetAction('sleep');
        dismiss();
      },
    },
    {
      id: 'settings',
      label: 'Settings',
      hint: 'Voice, music, brain',
      run: () => {
        void openSettings().catch(() => {});
        dismiss();
      },
    },
    {
      id: 'hide',
      label: 'Hide Bozo',
      hint: 'Back via the tray',
      run: () => {
        void setPetVisible(false).catch(() => {});
        dismiss();
      },
    },
  ];

  return (
    <main className="menu">
      <form
        className="menu__ask"
        onSubmit={(event) => {
          event.preventDefault();
          ask();
        }}
      >
        <label className="sr-only" htmlFor="ask">
          Ask Bozo a question
        </label>
        <input
          id="ask"
          ref={inputRef}
          className="menu__input"
          type="text"
          autoComplete="off"
          placeholder="Ask me something…"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
        <button type="submit" className="btn menu__send" disabled={question.trim().length === 0}>
          Ask
        </button>
      </form>

      <ul className="menu__list">
        {actions.map((action) => (
          <li key={action.id}>
            <button type="button" className="menu__item" onClick={() => void action.run()}>
              <span className="menu__label">{action.label}</span>
              <span className="menu__hint">{action.hint}</span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
