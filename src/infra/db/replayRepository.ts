import type { Pool, ResultSetHeader } from 'mysql2/promise';
import type { ReplayRepository } from '../../application/ports.js';

export class ReplayRepositoryMySQL implements ReplayRepository {
  constructor(private readonly pool: Pool) {}

  async checkAndMark(messageId: string): Promise<boolean> {
    // INSERT IGNORE: if the message_id already exists (UNIQUE PK), affected rows = 0.
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT IGNORE INTO webhook_events (message_id) VALUES (?)`,
      [messageId],
    );
    return result.affectedRows > 0;
  }
}
