#!/bin/sh
# Creates the least-privilege user used by the service. Password comes from env, never from the repo.
set -eu
: "${MYSQL_APP_USER:?}" "${MYSQL_APP_PASSWORD:?}" "${MYSQL_DATABASE:?}"

mysql -uroot -p"${MYSQL_ROOT_PASSWORD}" <<SQL
CREATE USER IF NOT EXISTS '${MYSQL_APP_USER}'@'%' IDENTIFIED BY '${MYSQL_APP_PASSWORD}';
-- Read-only on business data. The service never writes customers/cases/pendencies.
GRANT SELECT ON \`${MYSQL_DATABASE}\`.customers        TO '${MYSQL_APP_USER}'@'%';
GRANT SELECT ON \`${MYSQL_DATABASE}\`.cases            TO '${MYSQL_APP_USER}'@'%';
GRANT SELECT ON \`${MYSQL_DATABASE}\`.case_pendencies  TO '${MYSQL_APP_USER}'@'%';
-- Replay table and audit trail: insert-only (no UPDATE/DELETE).
GRANT SELECT, INSERT ON \`${MYSQL_DATABASE}\`.webhook_events TO '${MYSQL_APP_USER}'@'%';
GRANT SELECT, INSERT ON \`${MYSQL_DATABASE}\`.audit_log      TO '${MYSQL_APP_USER}'@'%';
GRANT SELECT, INSERT ON \`${MYSQL_DATABASE}\`.handoffs       TO '${MYSQL_APP_USER}'@'%';
-- Rate limiter upserts counters and prunes old windows.
GRANT SELECT, INSERT, UPDATE, DELETE ON \`${MYSQL_DATABASE}\`.rate_limits TO '${MYSQL_APP_USER}'@'%';
FLUSH PRIVILEGES;
SQL
