import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { RateLimitRepository } from '../../application/ports.js';

interface HitsRow extends RowDataPacket {
  hits: number;
}

export class RateLimitRepositoryMySQL implements RateLimitRepository {
  constructor(private readonly pool: Pool) {}

  async checkAndIncrement(phone: string, limitPerMinute: number): Promise<boolean> {
    // Truncate to current minute for the fixed window.
    const windowStart = new Date();
    windowStart.setSeconds(0, 0);

    await this.pool.execute(
      `INSERT INTO rate_limits (phone_e164, window_start, hits)
            VALUES (?, ?, 1)
            ON DUPLICATE KEY UPDATE hits = hits + 1`,
      [phone, windowStart],
    );

    const [rows] = await this.pool.execute<HitsRow[]>(
      `SELECT hits FROM rate_limits WHERE phone_e164 = ? AND window_start = ?`,
      [phone, windowStart],
    );

    return rows.length > 0 && (rows[0]?.hits ?? 0) <= limitPerMinute;
  }
}
