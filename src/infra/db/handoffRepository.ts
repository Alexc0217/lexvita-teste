import type { Pool } from 'mysql2/promise';
import type { HandoffRepository, HandoffReason } from '../../application/ports.js';

export class HandoffRepositoryMySQL implements HandoffRepository {
  constructor(private readonly pool: Pool) {}

  async create(customerId: bigint | null, reason: HandoffReason): Promise<void> {
    await this.pool.execute(
      `INSERT INTO handoffs (customer_id, reason) VALUES (?, ?)`,
      [customerId ?? null, reason],
    );
  }
}
