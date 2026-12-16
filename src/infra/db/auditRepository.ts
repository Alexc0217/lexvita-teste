import type { Pool } from 'mysql2/promise';
import type { AuditPort } from '../../application/ports.js';

export class AuditRepositoryMySQL implements AuditPort {
  constructor(private readonly pool: Pool) {}

  async log(
    requestId: string,
    eventType: string,
    customerId: bigint | null,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.pool.execute(
      `INSERT INTO audit_log (request_id, event_type, customer_id, payload) VALUES (?, ?, ?, ?)`,
      [requestId, eventType, customerId ?? null, JSON.stringify(payload)],
    );
  }
}
