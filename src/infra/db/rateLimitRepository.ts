import type { Pool, ResultSetHeader } from 'mysql2/promise';
import type { RateLimitRepository } from '../../application/ports.js';

export class RateLimitRepositoryMySQL implements RateLimitRepository {
  constructor(private readonly pool: Pool) {}

  async checkAndIncrement(phone: string, limitPerMinute: number): Promise<boolean> {
    // Truncate to current minute for the fixed window.
    const windowStart = new Date();
    windowStart.setSeconds(0, 0);

    // LAST_INSERT_ID(expr) makes the statement report the counter value *it* produced in
    // insertId, so concurrent requests never read each other's increments.
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO rate_limits (phone_e164, window_start, hits)
            VALUES (?, ?, LAST_INSERT_ID(1))
            ON DUPLICATE KEY UPDATE hits = LAST_INSERT_ID(hits + 1)`,
      [phone, windowStart],
    );

    return result.insertId <= limitPerMinute;
  }
}
