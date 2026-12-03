-- Migration 002: CI/CD Repositories & Deployment Runs

CREATE TABLE IF NOT EXISTS devops_cicd_repos (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL UNIQUE,
    git_url VARCHAR(300) NOT NULL,
    branch VARCHAR(64) NOT NULL DEFAULT 'master',
    local_path VARCHAR(300) NOT NULL,
    compose_file VARCHAR(300) NOT NULL DEFAULT 'docker-compose.yml',
    compose_workdir VARCHAR(300),
    target_services VARCHAR(200) DEFAULT '',
    template_type VARCHAR(40) DEFAULT 'custom',
    service_port INT DEFAULT 3000,
    webhook_secret VARCHAR(128) NOT NULL,
    auto_deploy_on_push BOOLEAN NOT NULL DEFAULT TRUE,
    last_commit_sha VARCHAR(64),
    last_commit_message TEXT,
    last_status VARCHAR(20) DEFAULT 'IDLE',
    last_deployed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS devops_cicd_runs (
    id BIGSERIAL PRIMARY KEY,
    repo_id INT NOT NULL REFERENCES devops_cicd_repos(id) ON DELETE CASCADE,
    trigger_type VARCHAR(20) NOT NULL DEFAULT 'MANUAL', -- MANUAL, WEBHOOK
    triggered_by VARCHAR(64) NOT NULL,
    commit_sha VARCHAR(64),
    commit_message TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'RUNNING', -- RUNNING, SUCCESS, FAILED
    build_logs TEXT,
    duration_ms INT DEFAULT 0,
    started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    finished_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_devops_cicd_runs_repo ON devops_cicd_runs(repo_id, id DESC);

INSERT INTO devops_cicd_repos (
    name, git_url, branch, local_path, compose_file, compose_workdir, target_services, webhook_secret, last_status
) VALUES
(
    'OneERP (Backend + Frontend)',
    'https://github.com/lvstants03/OneERP.git',
    'master',
    'D:\OneERP\OneERP',
    'D:\OneERP\OneERP\docker-compose.prod.yml',
    'D:\OneERP\OneERP',
    '',
    'whsec_oneerp_didicrew_2026',
    'SUCCESS'
),
(
    'Elevator Survival - apiServer',
    'https://github.com/Manes2008/apiServer.git',
    'master',
    'D:\Didicrew\elevatorSurvival\apiServer',
    'D:\Didicrew\elevatorSurvival\docker-compose.yml',
    'D:\Didicrew\elevatorSurvival',
    'elevator-api-server',
    'whsec_elevator_api_2026',
    'SUCCESS'
),
(
    'Elevator Survival - logicServer',
    'https://github.com/Manes2008/logicServer.git',
    'master',
    'D:\Didicrew\elevatorSurvival\logicServer',
    'D:\Didicrew\elevatorSurvival\docker-compose.yml',
    'D:\Didicrew\elevatorSurvival',
    'elevator-logic-server',
    'whsec_elevator_logic_2026',
    'SUCCESS'
)
ON CONFLICT (name) DO NOTHING;
