import type { Express } from 'express';
import type {
  AppServices,
  AuditPort,
  CaseRepository,
  CustomerRepository,
  HandoffRepository,
  HandoffReason,
  LlmPort,
  RateLimitRepository,
  ReplayRepository,
} from '../../src/application/ports.js';
import type { CaseStatus, CustomerRecord } from '../../src/domain/types.js';
import { createApp, type AppDependencies } from '../../src/infra/http/server.js';
import { signRequest } from '../../src/infra/http/hmac.js';
import { createLogger } from '../../src/infra/logging/logger.js';

// ── In-memory repositories ─────────────────────────────────────────────────

export class InMemoryCaseRepo implements CaseRepository {
  constructor(private readonly data: Map<bigint, CaseStatus>) {}
  async getStatusByCustomerId(customerId: bigint): Promise<CaseStatus | null> {
    return this.data.get(customerId) ?? null;
  }
}

export class InMemoryCustomerRepo implements CustomerRepository {
  constructor(private readonly data: Map<string, CustomerRecord>) {}
  async findByPhone(phone: string): Promise<CustomerRecord | null> {
    return this.data.get(phone) ?? null;
  }
}

export class InMemoryAuditRepo implements AuditPort {
  readonly entries: Array<{
    requestId: string;
    eventType: string;
    customerId: bigint | null;
    payload: Record<string, unknown>;
  }> = [];
  async log(
    requestId: string,
    eventType: string,
    customerId: bigint | null,
    payload: Record<string, unknown>,
  ): Promise<void> {
    this.entries.push({ requestId, eventType, customerId, payload });
  }
}

export class InMemoryHandoffRepo implements HandoffRepository {
  readonly entries: Array<{ customerId: bigint | null; reason: HandoffReason }> = [];
  async create(customerId: bigint | null, reason: HandoffReason): Promise<void> {
    this.entries.push({ customerId, reason });
  }
}

export class InMemoryRateLimitRepo implements RateLimitRepository {
  private counts = new Map<string, number>();
  async checkAndIncrement(phone: string, limitPerMinute: number): Promise<boolean> {
    const key = `${phone}:${Math.floor(Date.now() / 60000)}`;
    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);
    return count <= limitPerMinute;
  }
  reset(): void {
    this.counts.clear();
  }
}

export class InMemoryReplayRepo implements ReplayRepository {
  private seen = new Set<string>();
  async isKnown(messageId: string): Promise<boolean> {
    return this.seen.has(messageId);
  }
  async checkAndMark(messageId: string): Promise<boolean> {
    if (this.seen.has(messageId)) return false;
    this.seen.add(messageId);
    return true;
  }
}

// ── Seed data ──────────────────────────────────────────────────────────────

export const TEST_HMAC_SECRET = 'test-hmac-secret-32chars-minimum!';

export const MARIANA_PHONE = '+5511999990001';
export const JOANA_PHONE = '+5511999990002';

export const MARIANA_STATUS: CaseStatus = {
  customerFirstName: 'Mariana',
  stage: 'EM_ANALISE_INSS',
  stageLabel: 'Em análise no INSS',
  lastMovementDate: '2026-12-02',
  pendencies: [],
  pendencyLabels: [],
};

export const JOANA_STATUS: CaseStatus = {
  customerFirstName: 'Joana',
  stage: 'PROTOCOLADO',
  stageLabel: 'Protocolado no INSS',
  lastMovementDate: '2026-11-20',
  pendencies: ['DOCUMENTO_FALTANDO'],
  pendencyLabels: ['Documento faltando'],
};

export const PAULA_STATUS: CaseStatus = {
  customerFirstName: 'Paula',
  stage: 'EXIGENCIA',
  stageLabel: 'Com exigência do INSS',
  lastMovementDate: '2026-12-10',
  pendencies: ['ASSINATURA_PENDENTE'],
  pendencyLabels: ['Assinatura pendente'],
};

export function makeTestCustomerRepo(): InMemoryCustomerRepo {
  return new InMemoryCustomerRepo(
    new Map([
      [MARIANA_PHONE, { id: 1n, firstName: 'Mariana', phoneE164: MARIANA_PHONE, caseId: 1n }],
      [JOANA_PHONE, { id: 2n, firstName: 'Joana', phoneE164: JOANA_PHONE, caseId: 2n }],
    ]),
  );
}

export function makeTestCaseRepo(): InMemoryCaseRepo {
  return new InMemoryCaseRepo(
    new Map([
      [1n, MARIANA_STATUS],
      [2n, JOANA_STATUS],
      [3n, PAULA_STATUS],
    ]),
  );
}

// ── App factory for HTTP tests ─────────────────────────────────────────────

export interface TestAppOptions {
  demoChatEnabled?: boolean;
  checkReadiness?: AppDependencies['checkReadiness'];
}

/** Builds the real Express app (all middleware, error handling) over in-memory adapters. */
export function makeTestApp(
  llm: LlmPort,
  overrides: Partial<AppServices> = {},
  options: TestAppOptions = {},
): { app: Express; services: AppServices } {
  const services: AppServices = {
    llm,
    customerRepo: makeTestCustomerRepo(),
    caseRepo: makeTestCaseRepo(),
    auditRepo: new InMemoryAuditRepo(),
    handoffRepo: new InMemoryHandoffRepo(),
    rateLimitRepo: new InMemoryRateLimitRepo(),
    replayRepo: new InMemoryReplayRepo(),
    ...overrides,
  };

  const app = createApp({
    services,
    config: { HMAC_SECRET: TEST_HMAC_SECRET, DEMO_CHAT_ENABLED: options.demoChatEnabled ?? false },
    logger: createLogger('silent'),
    checkReadiness: options.checkReadiness ?? (async (): Promise<void> => undefined),
  });
  return { app, services };
}

// ── HTTP request helper ────────────────────────────────────────────────────

export function makeWebhookBody(
  override: Partial<{
    message_id: string;
    timestamp: number;
    from: string;
    text: string;
  }> = {},
): { body: string; json: Record<string, unknown> } {
  const json = {
    message_id: `msg-${Date.now()}-${Math.random()}`,
    timestamp: Math.floor(Date.now() / 1000),
    from: MARIANA_PHONE,
    text: 'Como está o meu processo?',
    ...override,
  };
  return { body: JSON.stringify(json), json };
}

export function signedHeaders(
  body: string | Buffer,
  secret = TEST_HMAC_SECRET,
  timestamp?: number,
): Record<string, string> {
  const buf = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
  const { signature, timestamp: ts } = signRequest(secret, buf, timestamp);
  return {
    'Content-Type': 'application/json',
    'X-Timestamp': String(ts),
    'X-Signature': signature,
  };
}
