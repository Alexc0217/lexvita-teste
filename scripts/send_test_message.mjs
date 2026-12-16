#!/usr/bin/env node
/**
 * Quick helper to send a signed test webhook message to the local service.
 * Usage: node scripts/send_test_message.mjs [phone] [text]
 */
import { createHmac } from 'node:crypto';

const SECRET = process.env.HMAC_SECRET ?? 'dev-hmac-secret-change-me';
const BASE_URL = process.env.SERVICE_URL ?? 'http://localhost:3000';
const phone = process.argv[2] ?? '+5511999990001';
const text = process.argv[3] ?? 'Como está o meu processo?';

const timestamp = Math.floor(Date.now() / 1000);
const body = JSON.stringify({
  message_id: `test-${Date.now()}`,
  timestamp,
  from: phone,
  text,
});

const mac = createHmac('sha256', SECRET).update(`${timestamp}.`).update(body).digest('hex');

const res = await fetch(`${BASE_URL}/webhook`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Timestamp': String(timestamp),
    'X-Signature': `sha256=${mac}`,
  },
  body,
});

console.log(`Status: ${res.status}`);
console.log(await res.json());
