import { Router } from "express";
import crypto from "crypto";
import { pool } from "../db/pool";
import {
  AuthRequest,
  extractClientIp,
  recordAuditLog,
  requireAuth,
  requireRole,
} from "../middleware/auth";

export const cicdRouter = Router();

const RUNNER_URL = process.env.RUNNER_URL || "http://host.docker.internal:4002";
const RUNNER_SECRET =
  process.env.RUNNER_SECRET || "didicrew-runner-secret-2026";

async function checkRunnerOnline(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(`${RUNNER_URL}/health`, { signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function triggerRepoDeploy(params: {
  repo: any;
  triggerType: "MANUAL" | "WEBHOOK";
  triggeredBy: string;
  userId: number | null;
  clientIp: string;
}): Promise<number> {
  const { repo, triggerType, triggeredBy, userId, clientIp } = params;

  const insertRun = await pool.query<{ id: number }>(
    `INSERT INTO devops_cicd_runs (repo_id, trigger_type, triggered_by, status, build_logs)
     VALUES ($1, $2, $3, 'RUNNING', 'Dispatching build job to Windows Host CI/CD Runner...')
     RETURNING id`,
    [repo.id, triggerType, triggeredBy]
  );
  const runId = insertRun.rows[0].id;

  await pool.query(
    "UPDATE devops_cicd_repos SET last_status = 'RUNNING' WHERE id = $1",
    [repo.id]
  );

  await recordAuditLog({
    userId,
    username: triggeredBy,
    action: `CICD_${triggerType}_DEPLOY`,
    target: repo.name,
    details: `Branch: ${repo.branch}`,
    clientIp,
    status: "SUCCESS",
  });

  // Execute asynchronously so HTTP response returns immediately
  (async () => {
    try {
      const runnerRes = await fetch(`${RUNNER_URL}/execute`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Runner-Secret": RUNNER_SECRET,
        },
        body: JSON.stringify({
          localPath: repo.local_path,
          gitUrl: repo.git_url,
          branch: repo.branch,
          composeFile: repo.compose_file,
          composeWorkdir: repo.compose_workdir,
          targetServices: repo.target_services || "",
          templateType: repo.template_type || "custom",
          servicePort: repo.service_port || 3000,
        }),
      });

      const data = (await runnerRes.json()) as {
        status: "SUCCESS" | "FAILED";
        commitSha?: string;
        commitMessage?: string;
        durationMs?: number;
        logs?: string;
      };

      const finalStatus = data.status === "SUCCESS" ? "SUCCESS" : "FAILED";
      await pool.query(
        `UPDATE devops_cicd_runs
         SET status = $1, commit_sha = $2, commit_message = $3, build_logs = $4, duration_ms = $5, finished_at = CURRENT_TIMESTAMP
         WHERE id = $6`,
        [
          finalStatus,
          data.commitSha || null,
          data.commitMessage || null,
          data.logs || "No output",
          data.durationMs || 0,
          runId,
        ]
      );

      await pool.query(
        `UPDATE devops_cicd_repos
         SET last_status = $1, last_commit_sha = COALESCE($2, last_commit_sha), last_commit_message = COALESCE($3, last_commit_message), last_deployed_at = CURRENT_TIMESTAMP
         WHERE id = $4`,
        [finalStatus, data.commitSha || null, data.commitMessage || null, repo.id]
      );
    } catch (err: any) {
      await pool.query(
        `UPDATE devops_cicd_runs
         SET status = 'FAILED', build_logs = $1, finished_at = CURRENT_TIMESTAMP
         WHERE id = $2`,
        [`[Runner Connection Error] ${err.message}`, runId]
      );
      await pool.query(
        "UPDATE devops_cicd_repos SET last_status = 'FAILED' WHERE id = $1",
        [repo.id]
      );
    }
  })();

  return runId;
}

// Public GitHub Webhook Receiver (verified via X-Hub-Signature-256 or X-Webhook-Secret)
cicdRouter.post("/webhook/:id", async (req, res) => {
  const repoId = Number(req.params.id);
  const clientIp = extractClientIp(req);

  try {
    const { rows } = await pool.query(
      "SELECT * FROM devops_cicd_repos WHERE id = $1",
      [repoId]
    );
    const repo = rows[0];
    if (!repo) {
      res.status(404).json({ status: "ERROR", message: "Repository not found" });
      return;
    }

    const ghSig = req.headers["x-hub-signature-256"] as string | undefined;
    const directSecret = req.headers["x-webhook-secret"] as string | undefined;

    if (ghSig) {
      const hmac =
        "sha256=" +
        crypto
          .createHmac("sha256", repo.webhook_secret)
          .update(JSON.stringify(req.body || {}))
          .digest("hex");
      if (ghSig !== hmac) {
        res.status(401).json({ status: "UNAUTHORIZED", message: "Invalid webhook signature" });
        return;
      }
    } else if (directSecret !== repo.webhook_secret) {
      res.status(401).json({ status: "UNAUTHORIZED", message: "Missing or invalid webhook secret" });
      return;
    }

    if (!repo.auto_deploy_on_push) {
      res.json({ status: "IGNORED", message: "Auto deploy is disabled for this repository" });
      return;
    }

    const ref = req.body?.ref as string | undefined;
    if (ref && ref !== `refs/heads/${repo.branch}`) {
      res.json({ status: "IGNORED", message: `Push to ${ref}, watching ${repo.branch}` });
      return;
    }

    const runId = await triggerRepoDeploy({
      repo,
      triggerType: "WEBHOOK",
      triggeredBy: req.body?.pusher?.name || "github-webhook",
      userId: null,
      clientIp,
    });

    res.json({ status: "OK", runId, message: `Deployment queued for ${repo.name}` });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

// Protected routes below
cicdRouter.use(requireAuth);

cicdRouter.get("/repos", requireRole(["SUPER_ADMIN", "OPERATOR", "DEVELOPER"]), async (_req, res) => {
  try {
    const [reposRes, runnerOnline] = await Promise.all([
      pool.query("SELECT * FROM devops_cicd_repos ORDER BY id ASC"),
      checkRunnerOnline(),
    ]);
    res.json({ status: "OK", runnerOnline, repos: reposRes.rows });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

cicdRouter.post("/repos", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (req: AuthRequest, res) => {
  const {
    name,
    gitUrl,
    branch = "master",
    localPath,
    composeFile = "docker-compose.yml",
    composeWorkdir,
    targetServices = "",
    templateType = "custom",
    servicePort = 3000,
    autoDeployOnPush = true,
  } = req.body || {};

  if (!name || !gitUrl || !localPath) {
    res.status(400).json({
      status: "ERROR",
      message: "name, gitUrl, and localPath are required",
    });
    return;
  }

  const webhookSecret = "whsec_" + crypto.randomBytes(16).toString("hex");
  try {
    const { rows } = await pool.query(
      `INSERT INTO devops_cicd_repos (
        name, git_url, branch, local_path, compose_file, compose_workdir,
        target_services, template_type, service_port, webhook_secret, auto_deploy_on_push
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      RETURNING *`,
      [
        String(name).trim(),
        String(gitUrl).trim(),
        String(branch).trim(),
        String(localPath).trim(),
        String(composeFile).trim(),
        composeWorkdir ? String(composeWorkdir).trim() : String(localPath).trim(),
        String(targetServices).trim(),
        String(templateType).trim(),
        Number(servicePort) || 3000,
        webhookSecret,
        Boolean(autoDeployOnPush),
      ]
    );

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: "CICD_REPO_ADDED",
      target: String(name).trim(),
      details: String(gitUrl).trim(),
      clientIp: extractClientIp(req),
    });

    res.status(201).json({ status: "OK", repo: rows[0] });
  } catch (err: any) {
    res.status(400).json({ status: "ERROR", message: err.message });
  }
});

cicdRouter.delete("/repos/:id", requireRole(["SUPER_ADMIN"]), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    const { rows } = await pool.query(
      "DELETE FROM devops_cicd_repos WHERE id = $1 RETURNING name",
      [id]
    );
    if (rows.length === 0) {
      res.status(404).json({ status: "ERROR", message: "Repository not found" });
      return;
    }
    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: "CICD_REPO_REMOVED",
      target: rows[0].name,
      clientIp: extractClientIp(req),
    });
    res.json({ status: "OK" });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

cicdRouter.post("/repos/:id/deploy", requireRole(["SUPER_ADMIN", "OPERATOR", "DEVELOPER"]), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    const { rows } = await pool.query(
      "SELECT * FROM devops_cicd_repos WHERE id = $1",
      [id]
    );
    const repo = rows[0];
    if (!repo) {
      res.status(404).json({ status: "ERROR", message: "Repository not found" });
      return;
    }

    const runnerOnline = await checkRunnerOnline();
    if (!runnerOnline) {
      res.status(503).json({
        status: "ERROR",
        message: "Windows Host CI/CD Runner (:4002) is offline. Run start-runner.ps1 on host.",
      });
      return;
    }

    const runId = await triggerRepoDeploy({
      repo,
      triggerType: "MANUAL",
      triggeredBy: req.user!.username,
      userId: req.user!.id,
      clientIp: extractClientIp(req),
    });

    res.json({ status: "OK", runId, message: `Started CI/CD deployment for ${repo.name}` });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

cicdRouter.get("/runs", requireRole(["SUPER_ADMIN", "OPERATOR", "DEVELOPER"]), async (req, res) => {
  const limit = Math.min(Number(req.query.limit || 40), 100);
  try {
    const { rows } = await pool.query(
      `SELECT r.*, p.name AS repo_name, p.branch AS repo_branch
       FROM devops_cicd_runs r
       JOIN devops_cicd_repos p ON p.id = r.repo_id
       ORDER BY r.id DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ status: "OK", runs: rows });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});
