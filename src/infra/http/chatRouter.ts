import express, { type Router } from 'express';
import { z } from 'zod';
import { processInboundMessage } from '../../application/processInboundMessage.js';
import type { AppServices } from '../../application/ports.js';
import { parseBody } from './errors.js';
import { enforceRateLimit } from './middleware/rateLimit.js';

const chatBodySchema = z
  .object({
    phone: z.string().regex(/^\+[1-9][0-9]{7,14}$/),
    message: z.string().min(1).max(1000),
  })
  .strict();

/**
 * Demo chat endpoint used by the UI in /public.
 *
 * SECURITY: the phone here is NOT authenticated (no HMAC), so anyone can ask about any
 * customer. It is mounted only when DEMO_CHAT_ENABLED is true, which defaults to false
 * in production. It is still rate limited per phone.
 */
export function createChatRouter(services: AppServices): Router {
  const router = express.Router();

  router.post('/chat', express.json({ limit: '4kb' }), async (req, res) => {
    const body = parseBody(chatBodySchema, req.body);
    await enforceRateLimit(services.rateLimitRepo, body.phone);

    const result = await processInboundMessage({ phone: body.phone, text: body.message }, services);
    res.status(200).json({ reply: result.reply });
  });

  return router;
}
