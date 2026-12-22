/**
 * The little Markdown that chat models actually write — paragraphs, bullet
 * and numbered lists, fenced code, `code`, **bold** and [1]-style citations —
 * parsed into plain data. The panel renders it as React elements, so model
 * text never becomes HTML.
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'code'; text: string }
  | { type: 'cite'; n: number };

export type Block =
  | { type: 'p'; inline: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'list'; ordered: boolean; items: Inline[][] };

const INLINE = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\[(\d{1,2})\]/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const at = match.index ?? 0;
    if (at > last) out.push({ type: 'text', text: text.slice(last, at) });
    if (match[1] !== undefined) out.push({ type: 'code', text: match[1] });
    else if (match[2] !== undefined) out.push({ type: 'bold', text: match[2] });
    else out.push({ type: 'cite', n: Number(match[3]) });
    last = at + match[0].length;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
  return out;
}

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d{1,3}[.)]\s+(.*)$/;

export function parseRich(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let para: string[] = [];

  const flush = () => {
    if (para.length > 0) blocks.push({ type: 'p', inline: parseInline(para.join('\n')) });
    para = [];
  };

  let fence: string[] | null = null;
  for (const line of lines) {
    if (line.trimStart().startsWith('```')) {
      if (fence) blocks.push({ type: 'code', text: fence.join('\n') });
      else flush();
      fence = fence ? null : [];
      continue;
    }
    if (fence) {
      fence.push(line);
      continue;
    }
    const item = BULLET.exec(line) ?? NUMBERED.exec(line);
    if (item) {
      flush();
      const ordered = !BULLET.test(line);
      const inline = parseInline(item[1] ?? '');
      const prev = blocks.at(-1);
      if (prev?.type === 'list' && prev.ordered === ordered) prev.items.push(inline);
      else blocks.push({ type: 'list', ordered, items: [inline] });
      continue;
    }
    if (line.trim() === '') flush();
    else para.push(line);
  }
  // An unclosed fence (still streaming) runs to the end of the text.
  if (fence) blocks.push({ type: 'code', text: fence.join('\n') });
  flush();
  return blocks;
}
