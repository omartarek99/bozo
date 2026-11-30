import { describe, expect, it } from 'vitest';

import { CONTEXT_LIMIT, contextWindow, toApiMessages, type StoredMessage } from './history.ts';

let clock = 0;
const user = (text: string): StoredMessage => ({
  role: 'user',
  text,
  blocks: null,
  sources: null,
  emotion: null,
  action: null,
  toolUseId: null,
  createdAt: (clock += 1),
});

const assistant = (
  text: string,
  options: { toolUseId?: string; blocks?: unknown[] } = {},
): StoredMessage => ({
  role: 'assistant',
  text,
  blocks:
    options.blocks ??
    // A turn that reports a toolUseId always carries the matching tool_use
    // block, exactly as the API returns it.
    (options.toolUseId
      ? [
          { type: 'text', text },
          { type: 'tool_use', id: options.toolUseId, name: 'set_feeling', input: {} },
        ]
      : [{ type: 'text', text }]),
  sources: null,
  emotion: 'happy',
  action: 'none',
  toolUseId: options.toolUseId ?? null,
  createdAt: (clock += 1),
});

describe('toApiMessages', () => {
  it('alternates roles and keeps the text', () => {
    const api = toApiMessages([user('hi'), assistant('Beep! Hello.')]);
    expect(api).toHaveLength(2);
    expect(api[0]).toEqual({ role: 'user', content: [{ type: 'text', text: 'hi' }] });
    expect(api[1]?.role).toBe('assistant');
  });

  it('replays assistant blocks verbatim, encrypted search content included', () => {
    // The API rejects the request if encrypted_content is altered or dropped.
    const blocks = [
      { type: 'text', text: 'It is sunny.' },
      {
        type: 'web_search_tool_result',
        tool_use_id: 'srvtoolu_1',
        content: [
          {
            type: 'web_search_result',
            url: 'https://example.com',
            title: 'Weather',
            encrypted_content: 'EqgfCioIARgBIiQ3YTAwMjY1Mi1',
          },
        ],
      },
    ];
    const api = toApiMessages([user('weather?'), assistant('It is sunny.', { blocks })]);
    expect(api[1]?.content).toEqual(blocks);
  });

  it('opens the next user turn with the tool_result the API requires', () => {
    // A turn that ends on set_feeling leaves a tool_use with no result; the
    // next request is rejected unless the following user turn supplies one.
    const api = toApiMessages([
      user('hi'),
      assistant('Hello!', { toolUseId: 'tu_1' }),
      user('how are you?'),
    ]);

    const second = api[2];
    expect(second?.role).toBe('user');
    expect(second?.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu_1' });
    expect(second?.content[1]).toEqual({ type: 'text', text: 'how are you?' });
  });

  it('does not invent a tool_result when the turn had no tool call', () => {
    const api = toApiMessages([user('hi'), assistant('Hello!'), user('again')]);
    expect(api[2]?.content).toEqual([{ type: 'text', text: 'again' }]);
  });

  it('pairs each tool_result with its own turn across a long conversation', () => {
    const api = toApiMessages([
      user('one'),
      assistant('a', { toolUseId: 'tu_1' }),
      user('two'),
      assistant('b', { toolUseId: 'tu_2' }),
      user('three'),
    ]);
    expect(api[2]?.content[0]).toMatchObject({ tool_use_id: 'tu_1' });
    expect(api[4]?.content[0]).toMatchObject({ tool_use_id: 'tu_2' });
  });

  it('drops an assistant turn with no content rather than sending an invalid message', () => {
    const empty = assistant('', { blocks: [] });
    const api = toApiMessages([user('hi'), empty]);
    expect(api).toHaveLength(1);
  });

  it('falls back to the stored text when blocks were never saved', () => {
    const legacy: StoredMessage = { ...assistant('old reply'), blocks: null };
    const api = toApiMessages([user('hi'), legacy]);
    expect(api[1]?.content).toEqual([{ type: 'text', text: 'old reply' }]);
  });
});

describe('contextWindow', () => {
  it('passes a short conversation through unchanged', () => {
    const stored = [user('a'), assistant('b')];
    expect(contextWindow(stored)).toEqual(stored);
  });

  it('keeps the window to the limit', () => {
    const stored: StoredMessage[] = [];
    for (let i = 0; i < 40; i++) {
      stored.push(user(`q${i}`), assistant(`a${i}`));
    }
    expect(contextWindow(stored).length).toBeLessThanOrEqual(CONTEXT_LIMIT + 1);
  });

  it('always starts on a user turn', () => {
    // Starting on an assistant turn, or cutting between a tool_use and its
    // tool_result, produces a request the API rejects.
    for (let n = 1; n < 60; n++) {
      const stored: StoredMessage[] = [];
      for (let i = 0; i < n; i++) {
        stored.push(user(`q${i}`), assistant(`a${i}`, { toolUseId: `tu_${i}` }));
      }
      const window = contextWindow(stored);
      expect(window[0]?.role, `n=${n}`).toBe('user');
    }
  });

  it('never emits a tool_result without the tool_use that produced it', () => {
    const stored: StoredMessage[] = [];
    for (let i = 0; i < 30; i++) {
      stored.push(user(`q${i}`), assistant(`a${i}`, { toolUseId: `tu_${i}` }));
    }
    const api = toApiMessages(contextWindow(stored));

    const offered = new Set<string>();
    for (const message of api) {
      for (const block of message.content as Array<Record<string, unknown>>) {
        if (block.type === 'tool_use' && typeof block.id === 'string') offered.add(block.id);
        if (block.type === 'tool_result') {
          const id = block.tool_use_id as string;
          expect(offered.has(id), `orphan tool_result ${id}`).toBe(true);
        }
      }
    }
  });
});
