import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { CaseRepository } from '../../application/ports.js';
import { STAGE_LABELS, PENDENCY_LABELS, type CaseStatus, type PendencyCode, type Stage } from '../../domain/types.js';

interface CaseRow extends RowDataPacket {
  first_name: string;
  stage: Stage;
  last_movement_date: string;
}

interface PendencyRow extends RowDataPacket {
  code: PendencyCode;
}

export class CaseRepositoryMySQL implements CaseRepository {
  constructor(private readonly pool: Pool) {}

  async getStatusByCustomerId(customerId: bigint): Promise<CaseStatus | null> {
    const [caseRows] = await this.pool.execute<CaseRow[]>(
      // internal_note is intentionally excluded from the SELECT — it must never reach the model.
      `SELECT cu.first_name, ca.stage, DATE_FORMAT(ca.last_movement_date, '%Y-%m-%d') AS last_movement_date
         FROM cases ca
         JOIN customers cu ON cu.id = ca.customer_id
        WHERE ca.customer_id = ?
        LIMIT 1`,
      [customerId],
    );

    const caseRow = caseRows[0];
    if (!caseRow) return null;

    const [pendencyRows] = await this.pool.execute<PendencyRow[]>(
      `SELECT cp.code
         FROM case_pendencies cp
         JOIN cases ca ON ca.id = cp.case_id
        WHERE ca.customer_id = ? AND cp.resolved = 0`,
      [customerId],
    );

    const pendencies = pendencyRows.map((r) => r.code);

    return {
      customerFirstName: caseRow.first_name,
      stage: caseRow.stage,
      stageLabel: STAGE_LABELS[caseRow.stage],
      lastMovementDate: caseRow.last_movement_date,
      pendencies,
      pendencyLabels: pendencies.map((p) => PENDENCY_LABELS[p]),
    };
  }
}
