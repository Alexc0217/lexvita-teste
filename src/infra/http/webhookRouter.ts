import express, { type Router } from 'express';
import { z } from 'zod';
import { processInboundMessage } from '../../application/processInboundMessage.js';
import type { AppServices } from '../../application/ports.js';
import { parseBody } from './errors.js';
import { enforceRateLimit } from './middleware/rateLimit.js';
import { parseRawJson, verifyHmac } from './middleware/verifyHmac.js';

const E164_RE = /^\+[1-9][0-9]{7,14}$/;

const webhookBodySchema = z
  .object({
    message_id: z.string().min(1).max(128),
    timestamp: z.number().int(),
    from: z.string().regex(E164_RE),
    text: z.string().min(1).max(1000),
  })
  .strict();

/**
 * Signed webhook from the messaging provider. The order of the steps is a security
 * property: signature → parsing/validation → anti-replay → rate limit → AI pipeline.
 */
export function createWebhookRouter(services: AppServices, hmacSecret: string): Router {
  const router = express.Router();

  router.post(
    '/webhook',
    // Raw body is required: the HMAC is computed over the exact bytes received.
    express.raw({ type: 'application/json', limit: '4kb' }),
    verifyHmac(hmacSecret),
    parseRawJson,
    async (req, res) => {
      const body = parseBody(webhookBodySchema, req.body);

      // A known message_id is acknowledged without reprocessing (idempotent retries).
      // Checked before the rate limit so duplicates do not consume the sender's quota.
      if (await services.replayRepo.isKnown(body.message_id)) {
        res.status(200).json({ ok: true });
        return;
      }

      // Enforced before marking the id as seen: a 429'd message stays unmarked, so the
      // provider's later retry is processed instead of being acked as a duplicate.
      await enforceRateLimit(services.rateLimitRepo, body.from);

      // Atomic mark: if a concurrent duplicate won the race, ack without reprocessing.
      if (!(await services.replayRepo.checkAndMark(body.message_id))) {
        res.status(200).json({ ok: true });
        return;
      }

      const result = await processInboundMessage({ phone: body.from, text: body.text }, services);
      res.status(200).json({ reply: result.reply });
    },
  );

  return router;
}
