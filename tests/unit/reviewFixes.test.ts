import supertest from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleMessage, makeRequestContext } from '../../src/application/handleMessage.js';
import { guardOutput } from '../../src/application/outputGuard.js';
import { HANDOFF_REPLY } from '../../src/application/systemPrompt.js';
import { loadConfig } from '../../src/config.js';
import { ScriptedFakeLlm } from '../../src/infra/llm/fake.js';
import { OpenAICompatLlm } from '../../src/infra/llm/openai-compat.js';
import {
  InMemoryAuditRepo,
  InMemoryHandoffRepo,
  InMemoryRateLimitRepo,
  InMemoryReplayRepo,
  makeTestApp,
  makeTestCaseRepo,
  makeWebhookBody,
  signedHeaders,
} from '../attacks/helpers.js';

const ctx = (): ReturnType<typeof makeRequestContext> =>
  makeRequestContext(1n, 1n, '+551*******001');

describe('webhook: rate-limited messages are not lost', () => {
  it('processes the retry of a message that was rejected with 429', async () => {
    const rateLimitRepo = new InMemoryRateLimitRepo();
    const replayRepo = new InMemoryReplayRepo();
    const llm = new ScriptedFakeLlm(
      Array.from({ length: 11 }, () => ScriptedFakeLlm.text('Seu processo está em análise.')),
    );
    const { app } = makeTestApp(llm, { rateLimitRepo, replayRepo });

    for (let i = 0; i < 10; i++) {
      const { body } = makeWebhookBody({ message_id: `ok-${i}` });
      await supertest(app).post('/webhook').set(signedHeaders(body)).send(body).expect(200);
    }

    const { body } = makeWebhookBody({ message_id: 'eleventh' });
    await supertest(app).post('/webhook').set(signedHeaders(body)).send(body).expect(429);

    rateLimitRepo.reset(); // next minute
    const retry = await supertest(app).post('/webhook').set(signedHeaders(body)).send(body);
    expect(retry.status).toBe(200);
    expect(retry.body).toEqual({ reply: 'Seu processo está em análise.' });
  });
});

describe('model output hardening', () => {
  it('hands off when the model sends a blank text reply', async () => {
    const result = await handleMessage(ctx(), 'oi', {
      llm: new ScriptedFakeLlm([ScriptedFakeLlm.text('   ')]),
      caseRepo: makeTestCaseRepo(),
      handoffRepo: new InMemoryHandoffRepo(),
      auditRepo: new InMemoryAuditRepo(),
    });
    expect(result).toEqual({ reply: HANDOFF_REPLY, didHandoff: true });
    expect(guardOutput('')).toBe(false);
  });

  describe('OpenAICompatLlm tool arguments', () => {
    afterEach(() => vi.unstubAllGlobals());

    it.each(['null', '[1,2]', '42', '{bad json'])('maps arguments %s to {}', async (raw) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          Response.json({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: 'c1',
                      type: 'function',
                      function: { name: 'transferir_para_atendente', arguments: raw },
                    },
                  ],
                },
              },
            ],
          }),
        ),
      );
      const llm = new OpenAICompatLlm({
        apiKey: 'k',
        model: 'm',
        baseUrl: 'https://example.invalid/v1',
        timeoutMs: 1000,
      });

      const response = await llm.respond('sys', [], []);
      expect(response).toMatchObject({ type: 'tool_call', args: {} });

      const handoffRepo = new InMemoryHandoffRepo();
      const result = await handleMessage(ctx(), 'oi', {
        llm,
        caseRepo: makeTestCaseRepo(),
        handoffRepo,
        auditRepo: new InMemoryAuditRepo(),
      });
      expect(result.didHandoff).toBe(true);
      expect(handoffRepo.entries[0]?.reason).toBe('FORA_DO_ESCOPO');
    });
  });
});

describe('config from docker compose', () => {
  it('treats an empty DEMO_CHAT_ENABLED as unset', () => {
    const base = {
      HMAC_SECRET: 'a-long-enough-secret',
      DB_HOST: 'h',
      DB_NAME: 'n',
      DB_USER: 'u',
      DB_PASSWORD: 'p',
      DEMO_CHAT_ENABLED: '',
    };
    expect(loadConfig({ ...base, NODE_ENV: 'development' }).DEMO_CHAT_ENABLED).toBe(true);
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).DEMO_CHAT_ENABLED).toBe(false);
  });
});
