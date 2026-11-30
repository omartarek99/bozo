/**
 * Chat history in SQLite (§2), and the translation between what we store and
 * what the Messages API expects.
 *
 * Two things make this less trivial than "save the text":
 *
 *  1. Every `web_search_result` carries an `encrypted_content` blob that must
 *     be replayed byte-identical or the next request is rejected. So we store
 *     the assistant's raw content blocks, not just the rendered text.
 *  2. When Bozo calls `set_feeling`, the turn ends on a `tool_use` block. The
 *     next user turn has to open with a matching `tool_result` or the API
 *     rejects the conversation.
 */

import Database from '@tauri-apps/plugin-sql';

/** §5.3: history persists, last 200 messages. */
export const HISTORY_LIMIT = 200;

/** §5.4: send the last 20 messages as context. */
export const CONTEXT_LIMIT = 20;

export interface Source {
  url: string;
  title: string;
}

export interface StoredMessage {
  id?: number;
  role: 'user' | 'assistant';
  /** What is rendered in the panel. */
  text: string;
  /** Raw API content blocks, for assistant turns. Replayed verbatim. */
  blocks: unknown[] | null;
  sources: Source[] | null;
  emotion: string | null;
  action: string | null;
  /** `tool_use` id of a set_feeling call that still needs a tool_result. */
  toolUseId: string | null;
  createdAt: number;
}

interface Row {
  id: number;
  role: string;
  text: string;
  blocks: string | null;
  sources: string | null;
  emotion: string | null;
  action: string | null;
  tool_use_id: string | null;
  created_at: number;
}

let db: Database | null = null;

export async function open(): Promise<Database | null> {
  if (db) return db;
  try {
    db = await Database.load('sqlite:bozo.db');
    return db;
  } catch {
    // Outside Tauri (tests, plain browser): history is session-only.
    return null;
  }
}

function parse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function fromRow(row: Row): StoredMessage {
  return {
    id: row.id,
    role: row.role === 'assistant' ? 'assistant' : 'user',
    text: row.text,
    blocks: parse<unknown[] | null>(row.blocks, null),
    sources: parse<Source[] | null>(row.sources, null),
    emotion: row.emotion,
    action: row.action,
    toolUseId: row.tool_use_id,
    createdAt: row.created_at,
  };
}

export async function loadRecent(limit = HISTORY_LIMIT): Promise<StoredMessage[]> {
  const database = await open();
  if (!database) return [];
  const rows = await database.select<Row[]>(
    'SELECT * FROM messages ORDER BY id DESC LIMIT $1',
    [limit],
  );
  return rows.map(fromRow).reverse();
}

export async function append(message: StoredMessage): Promise<void> {
  const database = await open();
  if (!database) return;
  await database.execute(
    `INSERT INTO messages (role, text, blocks, sources, emotion, action, tool_use_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      message.role,
      message.text,
      message.blocks ? JSON.stringify(message.blocks) : null,
      message.sources ? JSON.stringify(message.sources) : null,
      message.emotion,
      message.action,
      message.toolUseId,
      message.createdAt,
    ],
  );
  // Keep only the newest HISTORY_LIMIT rows.
  await database.execute(
    `DELETE FROM messages WHERE id NOT IN (
       SELECT id FROM messages ORDER BY id DESC LIMIT $1
     )`,
    [HISTORY_LIMIT],
  );
}

export async function clear(): Promise<void> {
  const database = await open();
  if (!database) return;
  await database.execute('DELETE FROM messages');
}

/* ------------------------------------------------- stored -> API messages */

export interface ApiMessage {
  role: 'user' | 'assistant';
  content: unknown[];
}

/**
 * Build the `messages` array for the API from stored history.
 *
 * An assistant turn replays its raw blocks. A user turn that follows an
 * assistant turn ending in `set_feeling` opens with the matching `tool_result`,
 * which is what keeps the conversation valid.
 */
export function toApiMessages(stored: readonly StoredMessage[]): ApiMessage[] {
  const out: ApiMessage[] = [];
  let pendingToolUseId: string | null = null;

  for (const message of stored) {
    if (message.role === 'assistant') {
      const blocks = message.blocks ?? [{ type: 'text', text: message.text }];
      // An assistant turn with no content at all is not a valid API message.
      if (blocks.length === 0) continue;
      out.push({ role: 'assistant', content: blocks });
      pendingToolUseId = message.toolUseId;
      continue;
    }

    const content: unknown[] = [];
    if (pendingToolUseId) {
      content.push({
        type: 'tool_result',
        tool_use_id: pendingToolUseId,
        content: 'noted',
      });
      pendingToolUseId = null;
    }
    if (message.text.length > 0) {
      content.push({ type: 'text', text: message.text });
    }
    if (content.length === 0) continue;
    out.push({ role: 'user', content });
  }

  return out;
}

/**
 * Trim to the last `limit` messages without breaking the conversation.
 *
 * Cutting between an assistant `tool_use` and its `tool_result`, or starting
 * the window on an assistant turn, both produce a request the API rejects — so
 * the window is widened until it starts on a clean user turn.
 */
export function contextWindow(
  stored: readonly StoredMessage[],
  limit = CONTEXT_LIMIT,
): StoredMessage[] {
  if (stored.length <= limit) return [...stored];
  let start = stored.length - limit;
  while (start > 0 && stored[start]?.role !== 'user') start -= 1;
  // If no user turn was found going back, fall back to the whole tail.
  const window = stored.slice(start);
  return window[0]?.role === 'user' ? window : [...stored];
}
