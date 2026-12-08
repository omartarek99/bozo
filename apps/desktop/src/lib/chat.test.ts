import { describe, expect, it, vi } from 'vitest';

import { chatErrorMessage, sendMessage } from './chat.ts';
import { safeInvoke } from './bridge.ts';

vi.mock('./bridge.ts', () => ({ safeInvoke: vi.fn().mockResolvedValue(undefined) }));

it('only requests a web lookup on the explicitly selected turn', async () => {
  const provider = { kind: 'openai-compatible', model: 'example', baseUrl: null } as const;
  await sendMessage([], null, provider);
  await sendMessage([], null, provider, true);
  await sendMessage([], null, provider);
  const requests = vi.mocked(safeInvoke).mock.calls.map(([, args]) => args?.provider);
  expect(requests).toEqual([false, true, false].map((webSearch) => ({ ...provider, webSearch })));
});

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
