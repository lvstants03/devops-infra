import { Pool } from "pg";

export const DB_CONFIG = {
  host: process.env.DB_HOST || "oneerp-application-db-1",
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || "devops_portal",
  user: process.env.DB_USER || "company",
  password: process.env.DB_PASSWORD || "company",
};

export const pool = new Pool({
  host: DB_CONFIG.host,
  port: DB_CONFIG.port,
  database: DB_CONFIG.database,
  user: DB_CONFIG.user,
  password: DB_CONFIG.password,
  max: 15,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});
