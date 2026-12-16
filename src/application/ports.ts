import type { CaseStatus, CustomerRecord } from '../domain/types.js';

// ── Request context ────────────────────────────────────────────────────────
/** Immutable, server-derived context for one webhook request. Never trust caller-supplied IDs. */
export interface RequestContext {
  readonly requestId: string;
  readonly customerId: bigint;
  readonly caseId: bigint;
  readonly maskedPhone: string;
}

// ── Repositories ───────────────────────────────────────────────────────────
export interface CustomerRepository {
  findByPhone(phone: string): Promise<CustomerRecord | null>;
}

export interface CaseRepository {
  /** Returns the case status for `customerId`. Never includes internal_note. */
  getStatusByCustomerId(customerId: bigint): Promise<CaseStatus | null>;
}

export type HandoffReason =
  | 'INFO_INDISPONIVEL'
  | 'FORA_DO_ESCOPO'
  | 'PEDIDO_SUSPEITO'
  | 'CLIENTE_NAO_IDENTIFICADA'
  | 'RESPOSTA_REPROVADA'
  | 'ERRO_INTERNO';

export interface HandoffRepository {
  create(customerId: bigint | null, reason: HandoffReason): Promise<void>;
}

export interface AuditPort {
  log(
    requestId: string,
    eventType: string,
    customerId: bigint | null,
    payload: Record<string, unknown>,
  ): Promise<void>;
}

export interface RateLimitRepository {
  /** Returns true if the request is within the allowed rate. Increments the counter. */
  checkAndIncrement(phone: string, limitPerMinute: number): Promise<boolean>;
}

export interface ReplayRepository {
  /** Returns true if this messageId was already marked as seen. Does not mark it. */
  isKnown(messageId: string): Promise<boolean>;
  /** Returns true if this messageId is new. Marks it as seen atomically. */
  checkAndMark(messageId: string): Promise<boolean>;
}

// ── LLM Port ───────────────────────────────────────────────────────────────
export type AllowedToolName =
  'consultar_andamento' | 'transferir_para_atendente' | 'pedir_esclarecimento';

export interface ToolDefinition {
  name: AllowedToolName;
  description: string;
  inputSchema: Record<string, unknown>;
}

export type LlmMessage =
  | { role: 'user'; content: string }
  | {
      role: 'assistant_tool_call';
      toolCallId: string;
      toolName: string;
      args: Record<string, unknown>;
    }
  | { role: 'tool_result'; toolCallId: string; content: string };

export interface LlmToolCallResponse {
  type: 'tool_call';
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
}

export interface LlmTextResponse {
  type: 'text';
  content: string;
}

export type LlmResponse = LlmToolCallResponse | LlmTextResponse;

export interface LlmPort {
  /** Rejects with `LlmUnavailableError` when the provider fails (HTTP error, timeout, network). */
  respond(
    systemPrompt: string,
    messages: LlmMessage[],
    tools: ToolDefinition[],
  ): Promise<LlmResponse>;
}

/** The model provider could not answer. `httpStatus` is set when it replied with an HTTP error. */
export class LlmUnavailableError extends Error {
  override readonly name = 'LlmUnavailableError';

  constructor(
    message: string,
    readonly httpStatus?: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

// ── App services bag ───────────────────────────────────────────────────────
export interface AppServices {
  llm: LlmPort;
  customerRepo: CustomerRepository;
  caseRepo: CaseRepository;
  auditRepo: AuditPort;
  handoffRepo: HandoffRepository;
  rateLimitRepo: RateLimitRepository;
  replayRepo: ReplayRepository;
}
