import { describe, expect, it } from 'vitest';

import { parseInline, parseRich } from './rich.ts';

describe('parseRich', () => {
  it('keeps plain replies as one paragraph with their line breaks', () => {
    expect(parseRich('Beep!\nFound it.')).toEqual([
      { type: 'p', inline: [{ type: 'text', text: 'Beep!\nFound it.' }] },
    ]);
  });

  it('reads bold, code and citations inline', () => {
    expect(parseInline('**Canberra** is `AU` [2].')).toEqual([
      { type: 'bold', text: 'Canberra' },
      { type: 'text', text: ' is ' },
      { type: 'code', text: 'AU' },
      { type: 'text', text: ' ' },
      { type: 'cite', n: 2 },
      { type: 'text', text: '.' },
    ]);
  });

  it('groups bullet and numbered lists separately', () => {
    const blocks = parseRich('Steps:\n1. Wake\n2. Beep\n- milk\n- oil');
    expect(blocks.map((b) => b.type)).toEqual(['p', 'list', 'list']);
    expect(blocks[1]).toMatchObject({ ordered: true, items: [[{ text: 'Wake' }], [{ text: 'Beep' }]] });
    expect(blocks[2]).toMatchObject({ ordered: false });
  });

  it('keeps code fences verbatim, even while one is still streaming', () => {
    expect(parseRich('```js\nconst a = **b**;\n```')).toEqual([
      { type: 'code', text: 'const a = **b**;' },
    ]);
    expect(parseRich('Here:\n```\nhalf')).toEqual([
      { type: 'p', inline: [{ type: 'text', text: 'Here:' }] },
      { type: 'code', text: 'half' },
    ]);
  });

  it('leaves unmatched markers and markup as text', () => {
    expect(parseInline('2 * 3 ** 4 and <b>hi</b>')).toEqual([
      { type: 'text', text: '2 * 3 ** 4 and <b>hi</b>' },
    ]);
  });
});
