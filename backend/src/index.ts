import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import { runMigrations } from "./db/migrate";
import { authRouter } from "./routes/auth";
import { adminRouter } from "./routes/admin";
import { opsRouter } from "./routes/ops";
import { cicdRouter } from "./routes/cicd";
import { gameGateRouter } from "./routes/gameGate";
import { databaseRouter } from "./routes/database";
import { startHealthMonitorJob } from "./services/healthMonitor";

const app = express();
const PORT = Number(process.env.PORT || 4001);

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(
  cors({
    origin: [
      "https://devops.didinova.com",
      "http://localhost:4000",
      "http://localhost:3000",
    ],
    credentials: true,
  })
);
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

app.get("/api/health", (_req, res) => {
  res.json({ status: "OK", service: "Didicrew DevOps Backend" });
});

app.use("/api/auth", authRouter);
app.use("/api/admin", adminRouter);
app.use("/api/cicd", cicdRouter);
app.use("/api/game-gate", gameGateRouter);
app.use("/api/db", databaseRouter);
app.use("/api", opsRouter);

async function bootstrap() {
  await runMigrations();
  startHealthMonitorJob();
  app.listen(PORT, () => {
    console.log(`[DevOps Backend] Listening on port ${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error("[DevOps Backend] Fatal startup error:", err);
  process.exit(1);
});
