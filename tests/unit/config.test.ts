import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../../src/config.js';

const base = {
  HMAC_SECRET: 'a-long-enough-secret',
  DB_HOST: 'localhost',
  DB_NAME: 'lexvita',
  DB_USER: 'u',
  DB_PASSWORD: 'p',
};

describe('loadConfig', () => {
  it('loads a valid development config with safe defaults', () => {
    const config = loadConfig({ ...base, NODE_ENV: 'development' });
    expect(config.LLM_PROVIDER).toBe('fake');
    expect(config.LOG_LEVEL).toBe('info');
    expect(config.DEMO_CHAT_ENABLED).toBe(true);
    expect(Object.isFrozen(config)).toBe(true);
  });

  it('disables the demo chat by default in production', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).DEMO_CHAT_ENABLED).toBe(false);
  });

  it('parses DEMO_CHAT_ENABLED=false as false (not truthy string coercion)', () => {
    expect(loadConfig({ ...base, DEMO_CHAT_ENABLED: 'false' }).DEMO_CHAT_ENABLED).toBe(false);
  });

  it('refuses the dev HMAC default in production', () => {
    expect(() =>
      loadConfig({ ...base, NODE_ENV: 'production', HMAC_SECRET: 'dev-hmac-secret-change-me' }),
    ).toThrow(/production/);
  });

  it.each([
    ['groq', /GROQ_API_KEY/],
    ['gemini', /GEMINI_API_KEY/],
  ])('requires an API key for the %s provider', (provider, message) => {
    expect(() => loadConfig({ ...base, LLM_PROVIDER: provider })).toThrow(message);
  });

  it('reports invalid variables by name without echoing their values', () => {
    let error: unknown;
    try {
      loadConfig({ ...base, DB_PASSWORD: '', HMAC_SECRET: 'short' });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as Error).message).toMatch(/HMAC_SECRET/);
    expect((error as Error).message).not.toContain('short');
  });
});
