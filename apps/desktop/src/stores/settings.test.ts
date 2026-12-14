import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, migrate } from './settings.ts';

describe('offline setup', () => {
  it('opens built-in chat on a fresh installation without a model selection', () => {
    expect(DEFAULT_SETTINGS.provider).toBe('bundled');
    expect(migrate(undefined).provider).toBe('bundled');
    expect(migrate({}).provider).toBe('bundled');
    expect(migrate({ provider: 'bundled' }).provider).toBe('bundled');
  });

  it('preserves the selected provider during an upgrade', () => {
    expect(migrate({ provider: 'anthropic' }).provider).toBe('anthropic');
    expect(migrate({ provider: 'openai-compatible', endpointModel: 'my-model' }))
      .toMatchObject({ provider: 'openai-compatible', endpointModel: 'my-model' });
  });
});
