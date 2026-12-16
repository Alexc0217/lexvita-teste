import mysql, { type Pool } from 'mysql2/promise';
import type { AppConfig } from '../../config.js';

export function createPool(config: AppConfig): Pool {
  return mysql.createPool({
    host: config.DB_HOST,
    port: config.DB_PORT,
    database: config.DB_NAME,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    connectionLimit: 10,
    multipleStatements: false,
    supportBigNumbers: true,
    timezone: 'Z',
    // MySQL 8 uses caching_sha2_password by default; this lets mysql2 fetch the RSA key.
    allowPublicKeyRetrieval: true,
  });
}
