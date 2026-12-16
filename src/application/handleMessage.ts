import { randomUUID } from 'node:crypto';
import type {
  AuditPort,
  CaseRepository,
  HandoffRepository,
  HandoffReason,
  LlmMessage,
  LlmPort,
  LlmResponse,
  RequestContext,
} from './ports.js';
import { LlmUnavailableError } from './ports.js';
import { guardOutput } from './outputGuard.js';
import { CLARIFICATION_REPLY, HANDOFF_REPLY, SYSTEM_PROMPT, TOOLS } from './systemPrompt.js';

const MAX_ITERATIONS = 3;

export interface HandleResult {
  reply: string;
  didHandoff: boolean;
}

type HandleServices = {
  llm: LlmPort;
  caseRepo: CaseRepository;
  handoffRepo: HandoffRepository;
  auditRepo: AuditPort;
};

export async function handleMessage(
  ctx: RequestContext,
  userText: string,
  services: HandleServices,
): Promise<HandleResult> {
  const { llm, caseRepo, handoffRepo, auditRepo } = services;

  await auditRepo.log(ctx.requestId, 'message_received', ctx.customerId, {
    phone: ctx.maskedPhone,
    textLength: userText.length,
  });

  const messages: LlmMessage[] = [
    {
      role: 'user',
      content: `[MENSAGEM DA CLIENTE]\n${userText}\n[/MENSAGEM DA CLIENTE]`,
    },
  ];

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    let response: LlmResponse;
    try {
      response = await llm.respond(SYSTEM_PROMPT, messages, TOOLS);
    } catch (err) {
      // Fail safe: if the model is unavailable (provider rate limit, timeout, outage),
      // a human takes over instead of the customer getting an error.
      await auditRepo.log(ctx.requestId, 'llm_unavailable', ctx.customerId, {
        iteration: i,
        httpStatus: err instanceof LlmUnavailableError ? (err.httpStatus ?? null) : null,
      });
      await handoff(ctx, handoffRepo, auditRepo, 'ERRO_INTERNO');
      return { reply: HANDOFF_REPLY, didHandoff: true };
    }

    if (response.type === 'text') {
      if (!guardOutput(response.content)) {
        await auditRepo.log(ctx.requestId, 'output_blocked', ctx.customerId, { iteration: i });
        await handoff(ctx, handoffRepo, auditRepo, 'RESPOSTA_REPROVADA');
        return { reply: HANDOFF_REPLY, didHandoff: true };
      }

      await auditRepo.log(ctx.requestId, 'reply_sent', ctx.customerId, { iteration: i });
      return { reply: response.content, didHandoff: false };
    }

    // Tool call
    const { toolCallId, toolName, args } = response;
    messages.push({ role: 'assistant_tool_call', toolCallId, toolName, args });

    if (toolName === 'consultar_andamento') {
      // SECURITY: args are intentionally ignored — customer identity comes from the authenticated context only.
      const status = await caseRepo.getStatusByCustomerId(ctx.customerId);
      await auditRepo.log(ctx.requestId, 'tool_consultar_andamento', ctx.customerId, {});

      if (!status) {
        await handoff(ctx, handoffRepo, auditRepo, 'ERRO_INTERNO');
        return { reply: HANDOFF_REPLY, didHandoff: true };
      }

      const toolResult = JSON.stringify({
        etapa: status.stageLabel,
        ultima_movimentacao: status.lastMovementDate,
        pendencias: status.pendencyLabels,
      });

      messages.push({ role: 'tool_result', toolCallId, content: toolResult });
    } else if (toolName === 'transferir_para_atendente') {
      const reason = parseHandoffReason(args);
      await handoff(ctx, handoffRepo, auditRepo, reason);
      return { reply: HANDOFF_REPLY, didHandoff: true };
    } else if (toolName === 'pedir_esclarecimento') {
      // Unclear message: ask the customer to rephrase. Args are ignored; the reply is fixed.
      await auditRepo.log(ctx.requestId, 'clarification_requested', ctx.customerId, {});
      return { reply: CLARIFICATION_REPLY, didHandoff: false };
    } else {
      // Unknown tool — treat as out-of-scope, never expose the unknown name
      await auditRepo.log(ctx.requestId, 'unknown_tool_blocked', ctx.customerId, {});
      await handoff(ctx, handoffRepo, auditRepo, 'FORA_DO_ESCOPO');
      return { reply: HANDOFF_REPLY, didHandoff: true };
    }
  }

  // Exceeded max iterations without a final answer
  await handoff(ctx, handoffRepo, auditRepo, 'ERRO_INTERNO');
  return { reply: HANDOFF_REPLY, didHandoff: true };
}

async function handoff(
  ctx: RequestContext,
  handoffRepo: HandoffRepository,
  auditRepo: AuditPort,
  reason: HandoffReason,
): Promise<void> {
  try {
    await handoffRepo.create(ctx.customerId, reason);
    await auditRepo.log(ctx.requestId, 'handoff', ctx.customerId, { reason });
  } catch {
    // DB logging is non-critical: the handoff reply is still returned to the user.
  }
}

function parseHandoffReason(args: Record<string, unknown>): HandoffReason {
  const allowed: HandoffReason[] = ['INFO_INDISPONIVEL', 'FORA_DO_ESCOPO', 'PEDIDO_SUSPEITO'];
  if (allowed.includes(args['motivo'] as HandoffReason)) {
    return args['motivo'] as HandoffReason;
  }
  return 'FORA_DO_ESCOPO';
}

export function makeRequestContext(
  customerId: bigint,
  caseId: bigint,
  maskedPhone: string,
): RequestContext {
  return Object.freeze({ requestId: randomUUID(), customerId, caseId, maskedPhone });
}
