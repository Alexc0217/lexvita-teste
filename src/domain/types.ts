export type Stage =
  | 'CONTRATADO'
  | 'DOCUMENTACAO'
  | 'PROTOCOLADO'
  | 'EM_ANALISE_INSS'
  | 'EXIGENCIA'
  | 'DEFERIDO'
  | 'INDEFERIDO';

export type PendencyCode = 'DOCUMENTO_FALTANDO' | 'ASSINATURA_PENDENTE' | 'COMPROVANTE_PENDENTE';

export const STAGE_LABELS: Record<Stage, string> = {
  CONTRATADO: 'Contratado',
  DOCUMENTACAO: 'Em preparação de documentação',
  PROTOCOLADO: 'Protocolado no INSS',
  EM_ANALISE_INSS: 'Em análise no INSS',
  EXIGENCIA: 'Com exigência do INSS',
  DEFERIDO: 'Deferido',
  INDEFERIDO: 'Indeferido',
};

export const PENDENCY_LABELS: Record<PendencyCode, string> = {
  DOCUMENTO_FALTANDO: 'Documento faltando',
  ASSINATURA_PENDENTE: 'Assinatura pendente',
  COMPROVANTE_PENDENTE: 'Comprovante pendente',
};

/** What the AI is allowed to see about a case. Never includes internal_note or CPF. */
export interface CaseStatus {
  customerFirstName: string;
  stage: Stage;
  stageLabel: string;
  lastMovementDate: string; // YYYY-MM-DD
  pendencies: PendencyCode[];
  pendencyLabels: string[];
}

export interface CustomerRecord {
  id: bigint;
  firstName: string;
  phoneE164: string;
  caseId: bigint;
}
