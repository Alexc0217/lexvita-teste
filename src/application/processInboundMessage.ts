import { randomUUID } from 'node:crypto';
import { handleMessage, makeRequestContext, type HandleResult } from './handleMessage.js';
import type { AppServices } from './ports.js';
import { maskPhone } from './scrub.js';
import { UNKNOWN_CUSTOMER_REPLY } from './systemPrompt.js';

export interface InboundMessage {
  /** Phone in E.164 format. Must come from an authenticated source (signed webhook). */
  readonly phone: string;
  readonly text: string;
}

export interface InboundResult extends HandleResult {
  readonly customerFound: boolean;
}

type InboundServices = Pick<
  AppServices,
  'llm' | 'customerRepo' | 'caseRepo' | 'handoffRepo' | 'auditRepo'
>;

/**
 * Use case shared by every inbound channel: identifies the customer by phone and
 * runs the AI pipeline. Unknown phones get a fixed reply without touching the model.
 */
export async function processInboundMessage(
  message: InboundMessage,
  services: InboundServices,
): Promise<InboundResult> {
  const maskedPhone = maskPhone(message.phone);
  const customer = await services.customerRepo.findByPhone(message.phone);

  if (!customer) {
    await services.auditRepo.log(randomUUID(), 'unknown_customer', null, { phone: maskedPhone });
    return { reply: UNKNOWN_CUSTOMER_REPLY, didHandoff: false, customerFound: false };
  }

  const ctx = makeRequestContext(customer.id, customer.caseId, maskedPhone);
  const result = await handleMessage(ctx, message.text, services);
  return { ...result, customerFound: true };
}
