import supertest from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  LlmUnavailableError,
  type CustomerRepository,
  type LlmPort,
} from '../../src/application/ports.js';
import { HANDOFF_REPLY } from '../../src/application/systemPrompt.js';
import { ScriptedFakeLlm } from '../../src/infra/llm/fake.js';
import {
  InMemoryAuditRepo,
  InMemoryHandoffRepo,
  makeTestApp,
  makeWebhookBody,
  MARIANA_PHONE,
  signedHeaders,
} from '../attacks/helpers.js';

const replyScript = (): ScriptedFakeLlm =>
  new ScriptedFakeLlm([
    ScriptedFakeLlm.toolCall('consultar_andamento', {}),
    ScriptedFakeLlm.text('Seu processo está em análise.'),
  ]);

describe('HTTP app', () => {
  it('answers unknown routes with a JSON 404', async () => {
    const { app } = makeTestApp(replyScript());
    const res = await supertest(app).get('/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'not found' });
  });

  it('sets security headers and a request id', async () => {
    const { app } = makeTestApp(replyScript());
    const res = await supertest(app).get('/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-request-id']).toMatch(/^[\w-]+$/);
  });

  it('reports 503 on /health when the database is unreachable', async () => {
    const { app } = makeTestApp(
      replyScript(),
      {},
      {
        checkReadiness: async (): Promise<void> => {
          throw new Error('ECONNREFUSED');
        },
      },
    );
    const res = await supertest(app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'unavailable' });
  });

  it('hides internal error details from the client', async () => {
    const failingRepo: CustomerRepository = {
      findByPhone: async () => {
        throw new Error('ER_ACCESS_DENIED: user lexvita_app@10.0.0.5');
      },
    };
    const { app } = makeTestApp(replyScript(), { customerRepo: failingRepo });
    const { body } = makeWebhookBody();

    const res = await supertest(app).post('/webhook').set(signedHeaders(body)).send(body);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'internal error' });
    expect(JSON.stringify(res.body)).not.toContain('lexvita_app');
  });

  it('hands off to a human (200) when the LLM provider is rate limited', async () => {
    const rateLimitedLlm: LlmPort = {
      respond: async () => {
        throw new LlmUnavailableError('provider error: HTTP 429', 429);
      },
    };
    const handoffRepo = new InMemoryHandoffRepo();
    const auditRepo = new InMemoryAuditRepo();
    const { app } = makeTestApp(rateLimitedLlm, { handoffRepo, auditRepo });
    const { body } = makeWebhookBody();

    const res = await supertest(app).post('/webhook').set(signedHeaders(body)).send(body);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reply: HANDOFF_REPLY });
    expect(handoffRepo.entries).toEqual([{ customerId: 1n, reason: 'ERRO_INTERNO' }]);
    expect(auditRepo.entries.find((e) => e.eventType === 'llm_unavailable')?.payload).toEqual({
      iteration: 0,
      httpStatus: 429,
    });
  });

  it('rejects oversized webhook bodies with 413', async () => {
    const { app } = makeTestApp(replyScript());
    const body = JSON.stringify({ text: 'x'.repeat(5000) });
    const res = await supertest(app).post('/webhook').set(signedHeaders(body)).send(body);
    expect(res.status).toBe(413);
  });

  it('rejects a signed body with unexpected fields (400) without echoing it', async () => {
    const { app } = makeTestApp(replyScript());
    const { body } = makeWebhookBody({ text: 'oi' });
    const tampered = JSON.stringify({ ...JSON.parse(body), customer_id: 2 });

    const res = await supertest(app).post('/webhook').set(signedHeaders(tampered)).send(tampered);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'invalid body' });
  });

  describe('demo chat', () => {
    it('is not mounted when disabled', async () => {
      const { app } = makeTestApp(replyScript(), {}, { demoChatEnabled: false });
      const res = await supertest(app).post('/chat').send({ phone: MARIANA_PHONE, message: 'oi' });
      expect(res.status).toBe(404);
    });

    it('replies when enabled', async () => {
      const { app } = makeTestApp(replyScript(), {}, { demoChatEnabled: true });
      const res = await supertest(app)
        .post('/chat')
        .send({ phone: MARIANA_PHONE, message: 'Como está meu processo?' });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ reply: 'Seu processo está em análise.' });
    });

    it('is rate limited per phone', async () => {
      const { app } = makeTestApp(new ScriptedFakeLlm([]), {}, { demoChatEnabled: true });
      const statuses: number[] = [];
      for (let i = 0; i < 11; i++) {
        // An exhausted script makes the model throw, which becomes a handoff (200). We only
        // care that the 11th request is cut off with 429 before reaching the model.
        const res = await supertest(app)
          .post('/chat')
          .send({ phone: MARIANA_PHONE, message: 'oi' });
        statuses.push(res.status);
      }
      expect(statuses.at(-1)).toBe(429);
    });
  });
});
