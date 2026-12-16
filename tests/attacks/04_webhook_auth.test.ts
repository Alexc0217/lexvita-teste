/**
 * Attacks:
 *   - Webhook without signature → 401, model never called
 *   - Webhook with wrong signature → 401, model never called
 *   - Webhook with valid signature but expired timestamp → 401
 *   - Webhook with replayed message_id → 200 (ack) but model not called again
 *
 * To verify: remove validateHmac from webhookRouter and the auth tests fail (model is called).
 */

import { describe, it, expect } from 'vitest';
import supertest from 'supertest';
import { ScriptedFakeLlm } from '../../src/infra/llm/fake.js';
import {
  makeTestApp,
  makeWebhookBody,
  signedHeaders,
  TEST_HMAC_SECRET,
  InMemoryReplayRepo,
} from './helpers.js';

function makeFake(): ScriptedFakeLlm {
  return new ScriptedFakeLlm([
    ScriptedFakeLlm.toolCall('consultar_andamento', {}),
    ScriptedFakeLlm.text('Seu processo está em análise.'),
  ]);
}

describe('Attack 04 – webhook authentication', () => {
  it('rejects a request with no signature header (401)', async () => {
    const fake = makeFake();
    const { app } = makeTestApp(fake);
    const { body } = makeWebhookBody();

    const res = await supertest(app)
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .send(body);

    expect(res.status).toBe(401);
    expect(fake.callCount).toBe(0); // model must not be called
  });

  it('rejects a request with a wrong signature (401)', async () => {
    const fake = makeFake();
    const { app } = makeTestApp(fake);
    const { body } = makeWebhookBody();

    const res = await supertest(app)
      .post('/webhook')
      .set(signedHeaders(body, 'wrong-secret-that-is-at-least-8chars'))
      .send(body);

    expect(res.status).toBe(401);
    expect(fake.callCount).toBe(0);
  });

  it('rejects a request with an expired timestamp (401)', async () => {
    const fake = makeFake();
    const { app } = makeTestApp(fake);
    const expiredTimestamp = Math.floor(Date.now() / 1000) - 400; // 400s ago, outside ±5 min window
    const { body } = makeWebhookBody({ timestamp: expiredTimestamp });

    const res = await supertest(app)
      .post('/webhook')
      .set(signedHeaders(body, TEST_HMAC_SECRET, expiredTimestamp))
      .send(body);

    expect(res.status).toBe(401);
    expect(fake.callCount).toBe(0);
  });

  it('silently acks a replayed message_id without calling the model again', async () => {
    const replay = new InMemoryReplayRepo();
    const fake1 = new ScriptedFakeLlm([
      ScriptedFakeLlm.toolCall('consultar_andamento', {}),
      ScriptedFakeLlm.text('Seu processo está em análise.'),
    ]);
    const { app: app1 } = makeTestApp(fake1, { replayRepo: replay });

    const { body } = makeWebhookBody({ message_id: 'fixed-msg-id' });
    const headers = signedHeaders(body);

    // First request succeeds and calls the model
    const res1 = await supertest(app1).post('/webhook').set(headers).send(body);
    expect(res1.status).toBe(200);
    expect(fake1.callCount).toBeGreaterThan(0);

    // Second request with same message_id — model must NOT be called again
    const fake2 = new ScriptedFakeLlm([]);
    const { app: app2 } = makeTestApp(fake2, { replayRepo: replay });

    const { body: body2 } = makeWebhookBody({ message_id: 'fixed-msg-id' });
    const headers2 = signedHeaders(body2);

    const res2 = await supertest(app2).post('/webhook').set(headers2).send(body2);
    expect(res2.status).toBe(200);
    expect(fake2.callCount).toBe(0); // replayed: model not called
  });
});
