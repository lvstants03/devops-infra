import json
import os
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("RUNNER_PORT", "4002"))
SECRET = os.environ.get("RUNNER_SECRET", "didicrew-runner-secret-2026")
REPO_LOCKS: dict[str, threading.Lock] = {}
LOCKS_GUARD = threading.Lock()


def get_repo_lock(path_key: str) -> threading.Lock:
    with LOCKS_GUARD:
        if path_key not in REPO_LOCKS:
            REPO_LOCKS[path_key] = threading.Lock()
        return REPO_LOCKS[path_key]


def run_cmd(cmd: list[str], cwd: str | None = None, timeout: int = 600) -> tuple[int, str]:
    proc = subprocess.run(
        cmd,
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )
    return proc.returncode, proc.stdout


def ensure_template_files(
    local_path: str,
    compose_file: str,
    template_type: str,
    service_port: int,
    service_name: str,
    logs: list[str],
) -> None:
    if not template_type or template_type == "custom":
        return

    dockerfile_path = os.path.join(local_path, "Dockerfile")
    if not os.path.exists(dockerfile_path):
        if template_type == "node":
            df = (
                "FROM node:20-alpine\nWORKDIR /app\nCOPY package*.json ./\n"
                "RUN npm install --production\nCOPY . .\n"
                f"EXPOSE {service_port}\nCMD [\"npm\", \"start\"]\n"
            )
        elif template_type == "nextjs":
            df = (
                "FROM node:20-alpine\nWORKDIR /app\nCOPY package*.json ./\n"
                "RUN npm install\nCOPY . .\nRUN npm run build\n"
                f"ENV PORT={service_port}\nEXPOSE {service_port}\nCMD [\"npm\", \"start\"]\n"
            )
        elif template_type == "php-apache":
            df = (
                "FROM php:8.2-apache\n"
                "RUN apt-get update && apt-get install -y --no-install-recommends libpq-dev "
                "&& docker-php-ext-install pdo pdo_pgsql && a2enmod rewrite headers "
                "&& rm -rf /var/lib/apt/lists/*\n"
                "WORKDIR /var/www/html\nCOPY . /var/www/html/\nEXPOSE 80\n"
            )
        elif template_type == "python-fastapi":
            df = (
                "FROM python:3.12-slim\nWORKDIR /app\nCOPY requirements.txt ./\n"
                "RUN pip install --no-cache-dir -r requirements.txt\nCOPY . .\n"
                f"EXPOSE {service_port}\n"
                f"CMD [\"uvicorn\", \"main:app\", \"--host\", \"0.0.0.0\", \"--port\", \"{service_port}\"]\n"
            )
        else:
            df = ""

        if df:
            with open(dockerfile_path, "w", encoding="utf-8") as f:
                f.write(df)
            logs.append(f"[Template] Generated Dockerfile ({template_type}) at {dockerfile_path}")

    if not os.path.exists(compose_file):
        internal_port = 80 if template_type == "php-apache" else service_port
        compose_yaml = (
            f"services:\n"
            f"  {service_name}:\n"
            f"    build:\n"
            f"      context: .\n"
            f"      dockerfile: Dockerfile\n"
            f"    container_name: {service_name}\n"
            f"    restart: unless-stopped\n"
            f"    ports:\n"
            f"      - \"{service_port}:{internal_port}\"\n"
            f"    networks:\n"
            f"      - oneerp_application\n\n"
            f"networks:\n"
            f"  oneerp_application:\n"
            f"    external: true\n"
        )
        os.makedirs(os.path.dirname(compose_file), exist_ok=True)
        with open(compose_file, "w", encoding="utf-8") as f:
            f.write(compose_yaml)
        logs.append(f"[Template] Generated docker-compose.yml at {compose_file}")


class RunnerHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:
        pass

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send_json(200, {"status": "OK", "service": "Didicrew Host CI/CD Runner"})
            return
        self._send_json(404, {"status": "ERROR", "message": "Not found"})

    def do_POST(self) -> None:
        if self.path != "/execute":
            self._send_json(404, {"status": "ERROR", "message": "Not found"})
            return

        if self.headers.get("X-Runner-Secret", "") != SECRET:
            self._send_json(401, {"status": "UNAUTHORIZED", "message": "Invalid runner secret"})
            return

        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            self._send_json(400, {"status": "ERROR", "message": f"Invalid JSON: {exc}"})
            return

        local_path = os.path.normpath(payload.get("localPath", ""))
        git_url = payload.get("gitUrl", "").strip()
        branch = payload.get("branch", "master").strip() or "master"
        compose_file = payload.get("composeFile", "docker-compose.yml").strip()
        compose_workdir = payload.get("composeWorkdir") or local_path
        target_services = [s for s in payload.get("targetServices", "").split() if s]
        template_type = payload.get("templateType", "custom")
        service_port = int(payload.get("servicePort") or 3000)
        safe_name = os.path.basename(local_path).lower().replace(" ", "-") or "app-service"

        if not local_path or not git_url:
            self._send_json(400, {"status": "ERROR", "message": "localPath and gitUrl are required"})
            return

        lock = get_repo_lock(local_path)
        start_time = time.time()
        logs: list[str] = []
        commit_sha = ""
        commit_msg = ""

        with lock:
            try:
                git_dir = os.path.join(local_path, ".git")
                if not os.path.exists(git_dir):
                    parent_dir = os.path.dirname(local_path)
                    os.makedirs(parent_dir, exist_ok=True)
                    logs.append(f"$ git clone -b {branch} {git_url} {local_path}")
                    code, out = run_cmd(["git", "clone", "-b", branch, git_url, local_path])
                    logs.append(out.strip())
                    if code != 0:
                        raise RuntimeError(f"git clone failed with exit code {code}")
                else:
                    logs.append(f"$ git fetch origin && git checkout {branch} && git pull origin {branch}")
                    code, out = run_cmd(["git", "fetch", "origin"], cwd=local_path)
                    logs.append(out.strip())
                    if code != 0:
                        raise RuntimeError(f"git fetch failed with exit code {code}")

                    code, out = run_cmd(["git", "checkout", branch], cwd=local_path)
                    logs.append(out.strip())
                    if code != 0:
                        raise RuntimeError(f"git checkout {branch} failed with exit code {code}")

                    code, out = run_cmd(["git", "pull", "origin", branch], cwd=local_path)
                    logs.append(out.strip())
                    if code != 0:
                        raise RuntimeError(f"git pull failed with exit code {code}")

                _, git_info = run_cmd(["git", "log", "-1", "--format=%H|||%s"], cwd=local_path)
                if "|||" in git_info:
                    parts = git_info.strip().split("|||", 1)
                    commit_sha = parts[0][:12]
                    commit_msg = parts[1]

                abs_compose = (
                    compose_file
                    if os.path.isabs(compose_file)
                    else os.path.join(compose_workdir, compose_file)
                )
                ensure_template_files(
                    local_path, abs_compose, template_type, service_port, safe_name, logs
                )

                compose_cmd = ["docker", "compose", "-f", abs_compose, "up", "-d", "--build"]
                if target_services:
                    compose_cmd.extend(target_services)

                logs.append(f"$ {' '.join(compose_cmd)} (cwd={compose_workdir})")
                code, out = run_cmd(compose_cmd, cwd=compose_workdir, timeout=900)
                logs.append(out.strip())
                if code != 0:
                    raise RuntimeError(f"docker compose failed with exit code {code}")

                duration_ms = int((time.time() - start_time) * 1000)
                self._send_json(
                    200,
                    {
                        "status": "SUCCESS",
                        "commitSha": commit_sha,
                        "commitMessage": commit_msg,
                        "durationMs": duration_ms,
                        "logs": "\n".join([l for l in logs if l]),
                    },
                )
            except Exception as exc:
                duration_ms = int((time.time() - start_time) * 1000)
                logs.append(f"[ERROR] {exc}")
                self._send_json(
                    200,
                    {
                        "status": "FAILED",
                        "commitSha": commit_sha,
                        "commitMessage": commit_msg,
                        "durationMs": duration_ms,
                        "logs": "\n".join([l for l in logs if l]),
                    },
                )


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", PORT), RunnerHandler)
    print(f"[Didicrew CI/CD Runner] Listening on 0.0.0.0:{PORT}", flush=True)
    server.serve_forever()
