import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { ReplayRepository } from '../../application/ports.js';

export class ReplayRepositoryMySQL implements ReplayRepository {
  constructor(private readonly pool: Pool) {}

  async isKnown(messageId: string): Promise<boolean> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT 1 FROM webhook_events WHERE message_id = ? LIMIT 1`,
      [messageId],
    );
    return rows.length > 0;
  }

  async checkAndMark(messageId: string): Promise<boolean> {
    // INSERT IGNORE: if the message_id already exists (UNIQUE PK), affected rows = 0.
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT IGNORE INTO webhook_events (message_id) VALUES (?)`,
      [messageId],
    );
    return result.affectedRows > 0;
  }
}
