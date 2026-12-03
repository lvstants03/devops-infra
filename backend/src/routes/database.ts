import { Router } from "express";
import { Pool } from "pg";
import { DB_CONFIG } from "../db/pool";
import {
  AuthRequest,
  UserRole,
  extractClientIp,
  recordAuditLog,
  requireAuth,
  requireRole,
} from "../middleware/auth";

export const databaseRouter = Router();
databaseRouter.use(requireAuth);
databaseRouter.use(requireRole(["SUPER_ADMIN", "OPERATOR", "DEVELOPER"]));

interface DbTargetConfig {
  id: string;
  label: string;
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  allowedRoles: UserRole[];
  writableRoles: UserRole[];
}

const DB_TARGETS: DbTargetConfig[] = [
  {
    id: "elevator_survival",
    label: "Elevator Survival (Game)",
    host: DB_CONFIG.host,
    port: DB_CONFIG.port,
    database: "elevator_survival",
    user: DB_CONFIG.user,
    password: DB_CONFIG.password,
    allowedRoles: ["SUPER_ADMIN", "OPERATOR", "DEVELOPER", "VIEWER"],
    writableRoles: ["SUPER_ADMIN", "OPERATOR", "DEVELOPER"],
  },
  {
    id: "company",
    label: "OneERP (Company)",
    host: DB_CONFIG.host,
    port: DB_CONFIG.port,
    database: "company",
    user: DB_CONFIG.user,
    password: DB_CONFIG.password,
    allowedRoles: ["SUPER_ADMIN", "OPERATOR", "DEVELOPER", "VIEWER"],
    writableRoles: ["SUPER_ADMIN", "OPERATOR", "DEVELOPER"],
  },
  {
    id: "didicrew",
    label: "VideoCrew (didicrew)",
    host: process.env.VIDEOCREW_DB_HOST || "videocrew-db",
    port: Number(process.env.VIDEOCREW_DB_PORT || 5432),
    database: process.env.VIDEOCREW_DB_NAME || "didicrew",
    user: process.env.VIDEOCREW_DB_USER || "postgres",
    password: process.env.VIDEOCREW_DB_PASSWORD || "123456",
    allowedRoles: ["SUPER_ADMIN", "OPERATOR", "DEVELOPER", "VIEWER"],
    writableRoles: ["SUPER_ADMIN", "OPERATOR", "DEVELOPER"],
  },
  {
    id: "devops_portal",
    label: "DevOps Portal (System)",
    host: DB_CONFIG.host,
    port: DB_CONFIG.port,
    database: DB_CONFIG.database,
    user: DB_CONFIG.user,
    password: DB_CONFIG.password,
    allowedRoles: ["SUPER_ADMIN"],
    writableRoles: ["SUPER_ADMIN"],
  },
];

const targetPools = new Map<string, Pool>();

function getTargetPool(target: DbTargetConfig): Pool {
  let p = targetPools.get(target.id);
  if (!p) {
    p = new Pool({
      host: target.host,
      port: target.port,
      database: target.database,
      user: target.user,
      password: target.password,
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 4000,
    });
    targetPools.set(target.id, p);
  }
  return p;
}

function getAuthorizedTarget(
  targetId: string,
  roles: UserRole[]
): { target?: DbTargetConfig; canWrite: boolean; error?: string; status?: number } {
  const target = DB_TARGETS.find((t) => t.id === targetId);
  if (!target) {
    return { canWrite: false, error: "Database target not found", status: 404 };
  }
  if (!roles.some((r) => target.allowedRoles.includes(r))) {
    return { canWrite: false, error: "Forbidden for your role", status: 403 };
  }
  return {
    target,
    canWrite: roles.some((r) => target.writableRoles.includes(r)),
  };
}

function isValidIdent(name: string): boolean {
  return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name);
}

function quoteIdent(name: string): string {
  if (!isValidIdent(name)) {
    throw new Error(`Invalid identifier: ${name}`);
  }
  return `"${name}"`;
}

async function assertPublicTableExists(pool: Pool, table: string): Promise<void> {
  if (!isValidIdent(table)) {
    throw new Error("Invalid table name");
  }
  const check = await pool.query(
    `SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = $1 AND table_type = 'BASE TABLE'`,
    [table]
  );
  if (check.rows.length === 0) {
    throw new Error(`Table "${table}" does not exist in schema public`);
  }
}

function hasMultipleStatements(sql: string): boolean {
  let inSingle = false;
  let inDouble = false;
  const trimmed = sql.trim().replace(/;+$/, "");
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];
    if (ch === "'" && !inDouble) {
      if (inSingle && next === "'") {
        i++;
        continue;
      }
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
    } else if (ch === ";" && !inSingle && !inDouble) {
      return true;
    }
  }
  return false;
}

function getLeadingKeyword(sql: string): string {
  const cleaned = sql
    .replace(/--.*$/gm, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .trim();
  const match = cleaned.match(/^([a-zA-Z]+)/);
  return match ? match[1].toUpperCase() : "";
}

// 1. List available DB targets for the logged-in user
databaseRouter.get("/targets", async (req: AuthRequest, res) => {
  const roles = req.user!.roles;
  const visible = DB_TARGETS.filter((t) =>
    roles.some((r) => t.allowedRoles.includes(r))
  );
  const results = await Promise.all(
    visible.map(async (t) => {
      let connected = false;
      try {
        await getTargetPool(t).query("SELECT 1");
        connected = true;
      } catch {
        connected = false;
      }
      return {
        id: t.id,
        label: t.label,
        database: t.database,
        host: t.host,
        canWrite: roles.some((r) => t.writableRoles.includes(r)),
        connected,
      };
    })
  );
  res.json({ status: "OK", targets: results });
});

// 2. List tables in target DB
databaseRouter.get("/:target/tables", async (req: AuthRequest, res) => {
  const auth = getAuthorizedTarget(req.params.target, req.user!.roles);
  if (!auth.target) {
    res.status(auth.status || 403).json({ status: "ERROR", message: auth.error });
    return;
  }

  try {
    const pool = getTargetPool(auth.target);
    const { rows } = await pool.query(`
      SELECT
        t.table_name AS name,
        COALESCE(s.n_live_tup, 0)::bigint AS row_count,
        pg_size_pretty(pg_total_relation_size(quote_ident(t.table_schema) || '.' || quote_ident(t.table_name))) AS size_pretty
      FROM information_schema.tables t
      LEFT JOIN pg_stat_user_tables s
        ON s.schemaname = t.table_schema AND s.relname = t.table_name
      WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
      ORDER BY t.table_name ASC
    `);
    res.json({ status: "OK", tables: rows, canWrite: auth.canWrite });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

// 2b. Get full ER Diagram metadata (tables, columns with PK/FK, and foreign key relations)
databaseRouter.get("/:target/diagram", async (req: AuthRequest, res) => {
  const auth = getAuthorizedTarget(req.params.target, req.user!.roles);
  if (!auth.target) {
    res.status(auth.status || 403).json({ status: "ERROR", message: auth.error });
    return;
  }

  try {
    const pool = getTargetPool(auth.target);

    const [tablesRes, colsRes, relRes] = await Promise.all([
      pool.query<{ name: string }>(
        `SELECT table_name AS name
         FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
         ORDER BY table_name ASC`
      ),
      pool.query<{
        table_name: string;
        column_name: string;
        data_type: string;
        is_nullable: string;
        is_pk: boolean;
        is_fk: boolean;
      }>(
        `SELECT
          c.table_name,
          c.column_name,
          c.data_type,
          c.is_nullable,
          EXISTS (
            SELECT 1
            FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu
              ON tc.constraint_name = kcu.constraint_name
             AND tc.table_schema = kcu.table_schema
            WHERE tc.table_schema = c.table_schema
              AND tc.table_name = c.table_name
              AND tc.constraint_type = 'PRIMARY KEY'
              AND kcu.column_name = c.column_name
          ) AS is_pk,
          EXISTS (
            SELECT 1
            FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu
              ON tc.constraint_name = kcu.constraint_name
             AND tc.table_schema = kcu.table_schema
            WHERE tc.table_schema = c.table_schema
              AND tc.table_name = c.table_name
              AND tc.constraint_type = 'FOREIGN KEY'
              AND kcu.column_name = c.column_name
          ) AS is_fk
         FROM information_schema.columns c
         WHERE c.table_schema = 'public'
         ORDER BY c.table_name ASC, c.ordinal_position ASC`
      ),
      pool.query<{
        constraint_name: string;
        from_table: string;
        from_column: string;
        to_table: string;
        to_column: string;
      }>(
        `SELECT
          tc.constraint_name,
          tc.table_name AS from_table,
          kcu.column_name AS from_column,
          ccu.table_name AS to_table,
          ccu.column_name AS to_column
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
         JOIN information_schema.constraint_column_usage ccu
           ON ccu.constraint_name = tc.constraint_name
          AND ccu.table_schema = tc.table_schema
         WHERE tc.table_schema = 'public'
           AND tc.constraint_type = 'FOREIGN KEY'
         ORDER BY tc.table_name ASC, kcu.column_name ASC`
      ),
    ]);

    const colsByTable = new Map<string, typeof colsRes.rows>();
    for (const col of colsRes.rows) {
      const list = colsByTable.get(col.table_name) || [];
      list.push(col);
      colsByTable.set(col.table_name, list);
    }

    const tables = tablesRes.rows.map((t) => ({
      name: t.name,
      columns: colsByTable.get(t.name) || [],
    }));

    res.json({
      status: "OK",
      tables,
      relations: relRes.rows,
    });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

// 3. Get table schema + paginated rows
databaseRouter.get("/:target/tables/:table", async (req: AuthRequest, res) => {
  const auth = getAuthorizedTarget(req.params.target, req.user!.roles);
  if (!auth.target) {
    res.status(auth.status || 403).json({ status: "ERROR", message: auth.error });
    return;
  }

  const table = req.params.table;
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
  const offset = (page - 1) * limit;
  const search = String(req.query.search || "").trim();
  const sortCol = String(req.query.sortCol || "").trim();
  const sortDir = String(req.query.sortDir || "DESC").toUpperCase() === "ASC" ? "ASC" : "DESC";

  try {
    const pool = getTargetPool(auth.target);
    await assertPublicTableExists(pool, table);

    const colRes = await pool.query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
      is_primary_key: boolean;
    }>(
      `SELECT
        c.column_name,
        c.data_type,
        c.is_nullable,
        c.column_default,
        EXISTS (
          SELECT 1
          FROM information_schema.table_constraints tc
          JOIN information_schema.key_column_usage kcu
            ON tc.constraint_name = kcu.constraint_name
           AND tc.table_schema = kcu.table_schema
          WHERE tc.table_schema = c.table_schema
            AND tc.table_name = c.table_name
            AND tc.constraint_type = 'PRIMARY KEY'
            AND kcu.column_name = c.column_name
        ) AS is_primary_key
       FROM information_schema.columns c
       WHERE c.table_schema = 'public' AND c.table_name = $1
       ORDER BY c.ordinal_position ASC`,
      [table]
    );

    const columns = colRes.rows;
    const primaryKeys = columns.filter((c) => c.is_primary_key).map((c) => c.column_name);
    const colNames = columns.map((c) => c.column_name);

    const quotedTable = quoteIdent(table);
    const params: any[] = [];
    let whereSql = "";
    if (search && colNames.length > 0) {
      params.push(`%${search}%`);
      const clauses = colNames.map((c) => `CAST(${quoteIdent(c)} AS TEXT) ILIKE $1`);
      whereSql = `WHERE ${clauses.join(" OR ")}`;
    }

    let orderSql = "";
    if (sortCol && colNames.includes(sortCol)) {
      orderSql = `ORDER BY ${quoteIdent(sortCol)} ${sortDir}`;
    } else if (primaryKeys.length > 0) {
      orderSql = `ORDER BY ${quoteIdent(primaryKeys[0])} DESC`;
    }

    const countRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM ${quotedTable} ${whereSql}`,
      params
    );
    const totalCount = Number(countRes.rows[0]?.total || 0);

    const dataParams = [...params, limit, offset];
    const dataRes = await pool.query(
      `SELECT * FROM ${quotedTable} ${whereSql} ${orderSql} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      dataParams
    );

    res.json({
      status: "OK",
      table,
      canWrite: auth.canWrite,
      columns,
      primaryKeys,
      rows: dataRes.rows,
      totalCount,
      page,
      limit,
    });
  } catch (err: any) {
    res.status(400).json({ status: "ERROR", message: err.message });
  }
});

// 4. Update a row by primary key
databaseRouter.patch("/:target/tables/:table/row", async (req: AuthRequest, res) => {
  const auth = getAuthorizedTarget(req.params.target, req.user!.roles);
  if (!auth.target) {
    res.status(auth.status || 403).json({ status: "ERROR", message: auth.error });
    return;
  }
  if (!auth.canWrite) {
    res.status(403).json({ status: "FORBIDDEN", message: "Read-only role cannot update rows" });
    return;
  }

  const table = req.params.table;
  const pk = req.body?.pk as Record<string, any> | undefined;
  const updates = req.body?.updates as Record<string, any> | undefined;
  if (!pk || !updates || Object.keys(pk).length === 0 || Object.keys(updates).length === 0) {
    res.status(400).json({ status: "ERROR", message: "pk and updates are required" });
    return;
  }

  try {
    const pool = getTargetPool(auth.target);
    await assertPublicTableExists(pool, table);

    const setKeys = Object.keys(updates).filter(isValidIdent);
    const pkKeys = Object.keys(pk).filter(isValidIdent);
    if (setKeys.length === 0 || pkKeys.length === 0) {
      res.status(400).json({ status: "ERROR", message: "Invalid column names" });
      return;
    }

    const values: any[] = [];
    const setClauses = setKeys.map((k) => {
      values.push(updates[k]);
      return `${quoteIdent(k)} = $${values.length}`;
    });
    const whereClauses = pkKeys.map((k) => {
      values.push(pk[k]);
      return `${quoteIdent(k)} = $${values.length}`;
    });

    const sql = `UPDATE ${quoteIdent(table)} SET ${setClauses.join(", ")} WHERE ${whereClauses.join(" AND ")} RETURNING *`;
    const result = await pool.query(sql, values);

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: "DB_ROW_UPDATE",
      target: `${auth.target.id}.${table}`,
      details: `pk=${JSON.stringify(pk)} updated=${setKeys.join(",")}`,
      clientIp: extractClientIp(req),
    });

    res.json({ status: "OK", rowCount: result.rowCount, row: result.rows[0] || null });
  } catch (err: any) {
    res.status(400).json({ status: "ERROR", message: err.message });
  }
});

// 5. Delete a row by primary key
databaseRouter.delete("/:target/tables/:table/row", async (req: AuthRequest, res) => {
  const auth = getAuthorizedTarget(req.params.target, req.user!.roles);
  if (!auth.target) {
    res.status(auth.status || 403).json({ status: "ERROR", message: auth.error });
    return;
  }
  if (!auth.canWrite) {
    res.status(403).json({ status: "FORBIDDEN", message: "Read-only role cannot delete rows" });
    return;
  }

  const table = req.params.table;
  const pk = req.body?.pk as Record<string, any> | undefined;
  if (!pk || Object.keys(pk).length === 0) {
    res.status(400).json({ status: "ERROR", message: "pk is required" });
    return;
  }

  try {
    const pool = getTargetPool(auth.target);
    await assertPublicTableExists(pool, table);

    const pkKeys = Object.keys(pk).filter(isValidIdent);
    if (pkKeys.length === 0) {
      res.status(400).json({ status: "ERROR", message: "Invalid primary key columns" });
      return;
    }

    const values = pkKeys.map((k) => pk[k]);
    const whereClauses = pkKeys.map((k, idx) => `${quoteIdent(k)} = $${idx + 1}`);
    const result = await pool.query(
      `DELETE FROM ${quoteIdent(table)} WHERE ${whereClauses.join(" AND ")}`,
      values
    );

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: "DB_ROW_DELETE",
      target: `${auth.target.id}.${table}`,
      details: `pk=${JSON.stringify(pk)} rowCount=${result.rowCount}`,
      clientIp: extractClientIp(req),
    });

    res.json({ status: "OK", rowCount: result.rowCount });
  } catch (err: any) {
    res.status(400).json({ status: "ERROR", message: err.message });
  }
});

// 6. Truncate a table quickly (with explicit table name confirmation)
databaseRouter.post("/:target/tables/:table/truncate", async (req: AuthRequest, res) => {
  const auth = getAuthorizedTarget(req.params.target, req.user!.roles);
  if (!auth.target) {
    res.status(auth.status || 403).json({ status: "ERROR", message: auth.error });
    return;
  }
  if (!auth.canWrite) {
    res.status(403).json({ status: "FORBIDDEN", message: "Read-only role cannot truncate tables" });
    return;
  }

  const table = req.params.table;
  const confirmTable = String(req.body?.confirmTable || "").trim();
  const cascade = Boolean(req.body?.cascade);
  if (confirmTable !== table) {
    res.status(400).json({
      status: "ERROR",
      message: `Confirmation mismatch. Type "${table}" to confirm.`,
    });
    return;
  }

  try {
    const pool = getTargetPool(auth.target);
    await assertPublicTableExists(pool, table);
    await pool.query(
      `TRUNCATE TABLE ${quoteIdent(table)} RESTART IDENTITY ${cascade ? "CASCADE" : ""}`
    );

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: "DB_TABLE_TRUNCATE",
      target: `${auth.target.id}.${table}`,
      details: `cascade=${cascade}`,
      clientIp: extractClientIp(req),
    });

    res.json({ status: "OK", message: `Table "${table}" truncated.` });
  } catch (err: any) {
    res.status(400).json({ status: "ERROR", message: err.message });
  }
});

// 7. SQL Console execution with role-based permissions & guardrails
databaseRouter.post("/:target/query", async (req: AuthRequest, res) => {
  const auth = getAuthorizedTarget(req.params.target, req.user!.roles);
  if (!auth.target) {
    res.status(auth.status || 403).json({ status: "ERROR", message: auth.error });
    return;
  }

  const rawSql = String(req.body?.sql || "").trim();
  const confirmDangerous = Boolean(req.body?.confirmDangerous);
  if (!rawSql) {
    res.status(400).json({ status: "ERROR", message: "SQL query is required" });
    return;
  }
  if (hasMultipleStatements(rawSql)) {
    res.status(400).json({
      status: "ERROR",
      message: "Only a single SQL statement per execution is allowed.",
    });
    return;
  }

  const sql = rawSql.replace(/;+$/, "").trim();
  const keyword = getLeadingKeyword(sql);
  const roles = req.user!.roles;
  const isSuperAdmin = roles.includes("SUPER_ADMIN");
  const canDevWrite = roles.some((r) =>
    ["SUPER_ADMIN", "OPERATOR", "DEVELOPER"].includes(r)
  );

  const readKeywords = ["SELECT", "WITH", "EXPLAIN", "SHOW"];
  const devWriteKeywords = ["INSERT", "UPDATE", "DELETE", "TRUNCATE"];
  const adminKeywords = ["CREATE", "ALTER", "DROP"];

  if (![...readKeywords, ...devWriteKeywords, ...adminKeywords].includes(keyword)) {
    res.status(403).json({
      status: "FORBIDDEN",
      message: `Statement "${keyword || "UNKNOWN"}" is not permitted.`,
    });
    return;
  }

  if (!canDevWrite && !readKeywords.includes(keyword)) {
    res.status(403).json({
      status: "FORBIDDEN",
      message: "Your roles only allow read-only (SELECT) access.",
    });
    return;
  }

  if (!isSuperAdmin && adminKeywords.includes(keyword)) {
    res.status(403).json({
      status: "FORBIDDEN",
      message: `Only SUPER_ADMIN can run ${keyword} statements.`,
    });
    return;
  }

  if (!auth.canWrite && !readKeywords.includes(keyword)) {
    res.status(403).json({
      status: "FORBIDDEN",
      message: "This database target is read-only for your role.",
    });
    return;
  }

  const isMissingWhere =
    (keyword === "UPDATE" || keyword === "DELETE") && !/\bWHERE\b/i.test(sql);
  const isDestructive = keyword === "TRUNCATE" || keyword === "DROP" || isMissingWhere;
  if (isDestructive && !confirmDangerous) {
    res.status(400).json({
      status: "CONFIRM_REQUIRED",
      message: isMissingWhere
        ? `${keyword} without WHERE will affect every row. Confirm before running.`
        : `${keyword} is destructive. Confirm before running.`,
    });
    return;
  }

  const pool = getTargetPool(auth.target);
  const client = await pool.connect();
  const startedAt = Date.now();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL statement_timeout = '5000ms'");
    const result = await client.query(sql);
    await client.query("COMMIT");

    const durationMs = Date.now() - startedAt;
    const isRead = readKeywords.includes(keyword);
    const maxRows = 200;
    const truncated = isRead && result.rows.length > maxRows;
    const rows = truncated ? result.rows.slice(0, maxRows) : result.rows;
    const fields = result.fields?.map((f) => f.name) || [];

    if (!isRead) {
      await recordAuditLog({
        userId: req.user!.id,
        username: req.user!.username,
        action: `DB_SQL_${keyword}`,
        target: auth.target.id,
        details: `${sql.slice(0, 240)} (rowCount=${result.rowCount ?? 0})`,
        clientIp: extractClientIp(req),
      });
    }

    res.json({
      status: "OK",
      command: result.command || keyword,
      rowCount: result.rowCount ?? rows.length,
      fields,
      rows,
      truncated,
      durationMs,
    });
  } catch (err: any) {
    await client.query("ROLLBACK").catch(() => {});
    res.status(400).json({ status: "ERROR", message: err.message });
  } finally {
    client.release();
  }
});
