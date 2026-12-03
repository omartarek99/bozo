import { describe, expect, it } from 'vitest';

import { isSafeWebUrl } from './links.ts';

describe('isSafeWebUrl', () => {
  it('allows the web links a search result actually returns', () => {
    expect(isSafeWebUrl('https://example.com/a/b?c=1#d')).toBe(true);
    expect(isSafeWebUrl('http://example.com')).toBe(true);
  });

  it('refuses schemes that would make the OS do something', () => {
    // Each of these would be handed to the Windows shell by the opener
    // plugin, which is the whole reason this guard exists.
    for (const hostile of [
      'file:///C:/Windows/System32/cmd.exe',
      'javascript:alert(1)',
      'ms-settings:windowsupdate',
      'search-ms:query=secret',
      'vbscript:msgbox(1)',
      'data:text/html,<script>alert(1)</script>',
      'shell:startup',
    ]) {
      expect(isSafeWebUrl(hostile), hostile).toBe(false);
    }
  });

  it('refuses things that are not absolute URLs', () => {
    for (const bad of ['', '   ', 'example.com', '/etc/passwd', 'not a url']) {
      expect(isSafeWebUrl(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('is not fooled by a scheme hidden in the path or query', () => {
    // The scheme is whatever the parser says it is, not whatever appears first.
    expect(isSafeWebUrl('https://example.com/?next=javascript:alert(1)')).toBe(true);
    expect(isSafeWebUrl('javascript:void(location="https://example.com")')).toBe(false);
  });

  it('is case-insensitive about the scheme, as URL parsing is', () => {
    expect(isSafeWebUrl('HTTPS://example.com')).toBe(true);
    expect(isSafeWebUrl('JavaScript:alert(1)')).toBe(false);
  });
});
