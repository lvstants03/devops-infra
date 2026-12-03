import { Client } from "pg";
import fs from "fs";
import path from "path";
import bcrypt from "bcryptjs";
import { DB_CONFIG, pool } from "./pool";

async function ensureDatabaseExists(): Promise<void> {
  const adminClient = new Client({
    host: DB_CONFIG.host,
    port: DB_CONFIG.port,
    database: "postgres",
    user: DB_CONFIG.user,
    password: DB_CONFIG.password,
  });

  await adminClient.connect();
  try {
    const res = await adminClient.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [DB_CONFIG.database]
    );
    if (res.rowCount === 0) {
      await adminClient.query(`CREATE DATABASE "${DB_CONFIG.database}"`);
      console.log(`[Migrate] Created database '${DB_CONFIG.database}'`);
    }
  } finally {
    await adminClient.end();
  }
}

export async function runMigrations(): Promise<void> {
  await ensureDatabaseExists();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS devops_migrations (
      id SERIAL PRIMARY KEY,
      filename VARCHAR(255) NOT NULL UNIQUE,
      executed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const migrationsDir = path.resolve(__dirname, "../../migrations");
  if (!fs.existsSync(migrationsDir)) return;

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const appliedRes = await pool.query<{ filename: string }>(
    "SELECT filename FROM devops_migrations"
  );
  const applied = new Set(appliedRes.rows.map((r) => r.filename));

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query(
        "INSERT INTO devops_migrations (filename) VALUES ($1)",
        [file]
      );
      await client.query("COMMIT");
      console.log(`[Migrate] Applied ${file}`);
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(`[Migrate] Failed ${file}:`, err);
      throw err;
    } finally {
      client.release();
    }
  }

  await seedInitialData();
}

async function seedInitialData(): Promise<void> {
  const userCount = await pool.query<{ count: string }>(
    "SELECT COUNT(*) AS count FROM devops_users"
  );
  if (Number(userCount.rows[0]?.count || 0) === 0) {
    const defaultUser = process.env.ADMIN_USER || "admin";
    const defaultPass = process.env.ADMIN_PASS || "didicrew2026";
    const hash = await bcrypt.hash(defaultPass, 12);

    await pool.query(
      `INSERT INTO devops_users (username, email, full_name, password_hash, role)
       VALUES ($1, $2, $3, $4, 'SUPER_ADMIN')`,
      [defaultUser, "admin@didinova.com", "Didicrew Super Admin", hash]
    );
    console.log(`[Seed] Created default SUPER_ADMIN user '${defaultUser}' (bcrypt hashed)`);
  }

  const endpoints = [
    {
      name: "OneERP Frontend (Web UI)",
      subdomain: "https://oneerp.didinova.com",
      docsUrl: "https://oneerp.didinova.com",
      internalUrl: "http://oneerp-frontend-1:80/healthz",
    },
    {
      name: "OneERP Backend Service",
      subdomain: "https://erp.didinova.com",
      docsUrl: "https://erp.didinova.com/api/v1/health/live",
      internalUrl: "http://oneerp-backend-1:3000/api/v1/health/live",
    },
    {
      name: "Elevator Survival REST API",
      subdomain: "https://elevator-api.didinova.com",
      docsUrl: "https://elevator-api.didinova.com/docs",
      internalUrl: "http://elevator-api-server:80/api/health",
    },
    {
      name: "Elevator Survival Logic & Colyseus",
      subdomain: "https://elevator-logic.didinova.com",
      docsUrl: "https://elevator-logic.didinova.com/health",
      internalUrl: "http://elevator-logic-server:2567/health",
    },
    {
      name: "VideoCrew FastAPI Service",
      subdomain: "https://video.didinova.com",
      docsUrl: "https://video.didinova.com/docs",
      internalUrl: "http://videocrew-app:8000/docs",
    },
  ];

  for (const ep of endpoints) {
    await pool.query(
      `INSERT INTO devops_monitored_endpoints (name, subdomain, docs_url, internal_url)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (subdomain) DO UPDATE SET
         name = EXCLUDED.name,
         docs_url = EXCLUDED.docs_url,
         internal_url = EXCLUDED.internal_url`,
      [ep.name, ep.subdomain, ep.docsUrl, ep.internalUrl]
    );
  }
}
