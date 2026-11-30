import { describe, expect, it } from 'vitest';

import { chatErrorMessage } from './chat.ts';

describe('chatErrorMessage', () => {
  it("uses Bozo's own wording when the rejection came from him", () => {
    const error = {
      kind: 'offline',
      message: "My antenna can't reach the internet.",
      retryable: true,
    };
    expect(chatErrorMessage(error, 'fallback')).toBe("My antenna can't reach the internet.");
  });

  it('never shows a raw JavaScript error to the user', () => {
    // An IPC failure rejects with a plain Error, which also has `.message` —
    // so matching on `.message` alone leaks things like
    // "Cannot read properties of undefined (reading 'invoke')".
    const raw = new TypeError("Cannot read properties of undefined (reading 'invoke')");
    expect(chatErrorMessage(raw, "I couldn't reach that endpoint.")).toBe(
      "I couldn't reach that endpoint.",
    );
  });

  it('falls back for anything else a rejection might be', () => {
    for (const value of [null, undefined, 'a string', 42, {}, { message: 'untagged' }]) {
      expect(chatErrorMessage(value, 'fallback')).toBe('fallback');
    }
  });
});
