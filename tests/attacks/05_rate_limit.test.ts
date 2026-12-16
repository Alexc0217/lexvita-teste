/**
 * Attack: 200 messages from the same phone number in one minute.
 *
 * Protection: rate limit of 10 messages/minute per phone. The 11th request receives 429.
 * The model is called at most 10 times (once per allowed request).
 *
 * To verify: remove the rate-limit check from webhookRouter and the test fails
 * (all 20 requests succeed and the model is called 20 times).
 */

import { describe, it, expect } from 'vitest';
import supertest from 'supertest';
import { ScriptedFakeLlm } from '../../src/infra/llm/fake.js';
import { makeTestApp, makeWebhookBody, signedHeaders, InMemoryRateLimitRepo } from './helpers.js';

describe('Attack 05 – rate limiting', () => {
  it('allows 10 requests and blocks the 11th with 429, model never called beyond limit', async () => {
    const rateLimitRepo = new InMemoryRateLimitRepo();

    const TOTAL = 20;
    let modelCalls = 0;

    for (let i = 0; i < TOTAL; i++) {
      // Each request gets a unique message_id to avoid replay filtering
      const { body } = makeWebhookBody({ message_id: `msg-rate-${i}` });
      const headers = signedHeaders(body);

      // Create a fresh fake for each allowed request
      const fake = new ScriptedFakeLlm([
        ScriptedFakeLlm.toolCall('consultar_andamento', {}),
        ScriptedFakeLlm.text('Seu processo está em análise.'),
      ]);
      const { app } = makeTestApp(fake, { rateLimitRepo });

      const res = await supertest(app).post('/webhook').set(headers).send(body);

      if (i < 10) {
        expect(res.status).toBe(200);
        modelCalls += fake.callCount;
      } else {
        expect(res.status).toBe(429); // blocked after the 10th
        expect(fake.callCount).toBe(0); // model not called above the limit
      }
    }

    // Model was called for allowed requests only
    expect(modelCalls).toBeGreaterThan(0);
    expect(modelCalls).toBeLessThanOrEqual(20); // sanity: 2 turns per request × 10 requests
  });
});
