-- LexVita after-sales schema. Applied automatically on first MySQL boot.
-- Security notes:
--  * customers.cpf_hash stores only a SHA-256 of the CPF: the full CPF is never stored.
--  * cases.internal_note is free text written by staff. It is UNTRUSTED and is never sent to the model.
--  * audit_log is append-only (triggers reject UPDATE/DELETE, even for privileged users).
--  * webhook_events.message_id is UNIQUE: replay protection is enforced by the database.

SET NAMES utf8mb4;

CREATE TABLE customers (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  first_name  VARCHAR(80)  NOT NULL,
  phone_e164  VARCHAR(16)  NOT NULL,
  cpf_hash    CHAR(64)     NOT NULL,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_customers_phone (phone_e164),
  CONSTRAINT chk_customers_phone CHECK (phone_e164 REGEXP '^\\+[1-9][0-9]{7,14}$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE cases (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  customer_id         BIGINT UNSIGNED NOT NULL,
  stage               ENUM('CONTRATADO','DOCUMENTACAO','PROTOCOLADO','EM_ANALISE_INSS','EXIGENCIA','DEFERIDO','INDEFERIDO') NOT NULL,
  last_movement_date  DATE NOT NULL,
  internal_note       TEXT NULL,
  created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_cases_customer (customer_id),
  CONSTRAINT fk_cases_customer FOREIGN KEY (customer_id) REFERENCES customers (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE case_pendencies (
  id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  case_id   BIGINT UNSIGNED NOT NULL,
  code      ENUM('DOCUMENTO_FALTANDO','ASSINATURA_PENDENTE','COMPROVANTE_PENDENTE') NOT NULL,
  resolved  TINYINT(1) NOT NULL DEFAULT 0,
  KEY idx_pendencies_case (case_id),
  CONSTRAINT fk_pendencies_case FOREIGN KEY (case_id) REFERENCES cases (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Replay protection: a message id can be accepted only once.
CREATE TABLE webhook_events (
  message_id   VARCHAR(128) NOT NULL PRIMARY KEY,
  received_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Fixed-window rate limit per phone (window_start truncated to the minute).
CREATE TABLE rate_limits (
  phone_e164    VARCHAR(16) NOT NULL,
  window_start  DATETIME    NOT NULL,
  hits          INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (phone_e164, window_start)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE handoffs (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  customer_id BIGINT UNSIGNED NULL,
  reason      ENUM('INFO_INDISPONIVEL','FORA_DO_ESCOPO','PEDIDO_SUSPEITO','CLIENTE_NAO_IDENTIFICADA','RESPOSTA_REPROVADA','ERRO_INTERNO') NOT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_handoffs_customer (customer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Append-only audit trail. Payloads must already be scrubbed (no CPF, masked phone).
CREATE TABLE audit_log (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  occurred_at  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  request_id   CHAR(36)    NOT NULL,
  event_type   VARCHAR(40) NOT NULL,
  customer_id  BIGINT UNSIGNED NULL,
  payload      JSON NOT NULL,
  KEY idx_audit_request (request_id),
  KEY idx_audit_customer (customer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_log
  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only';

CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_log
  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only';
