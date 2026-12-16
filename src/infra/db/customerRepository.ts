import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { CustomerRepository } from '../../application/ports.js';
import type { CustomerRecord } from '../../domain/types.js';

interface CustomerRow extends RowDataPacket {
  id: number | string; // BIGINT: mysql2 returns number, or string beyond 2^53
  first_name: string;
  phone_e164: string;
  case_id: number | string;
}

export class CustomerRepositoryMySQL implements CustomerRepository {
  constructor(private readonly pool: Pool) {}

  async findByPhone(phone: string): Promise<CustomerRecord | null> {
    const [rows] = await this.pool.execute<CustomerRow[]>(
      `SELECT c.id, c.first_name, c.phone_e164, ca.id AS case_id
         FROM customers c
         JOIN cases ca ON ca.customer_id = c.id
        WHERE c.phone_e164 = ?
        LIMIT 1`,
      [phone],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: BigInt(row.id),
      firstName: row.first_name,
      phoneE164: row.phone_e164,
      caseId: BigInt(row.case_id),
    };
  }
}
