-- Migration 001: Auth, RBAC, Audit Logs & Monitoring Schema

CREATE TABLE IF NOT EXISTS devops_users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(64) NOT NULL UNIQUE,
    email VARCHAR(150) NOT NULL UNIQUE,
    full_name VARCHAR(120) NOT NULL DEFAULT 'Administrator',
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(32) NOT NULL DEFAULT 'VIEWER', -- SUPER_ADMIN, OPERATOR, VIEWER
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS devops_audit_logs (
    id BIGSERIAL PRIMARY KEY,
    user_id INT REFERENCES devops_users(id) ON DELETE SET NULL,
    username VARCHAR(64) NOT NULL,
    action VARCHAR(64) NOT NULL,
    target VARCHAR(150) NOT NULL,
    details TEXT,
    client_ip VARCHAR(64),
    status VARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_devops_audit_created_at ON devops_audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS devops_monitored_endpoints (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    subdomain VARCHAR(200) NOT NULL UNIQUE,
    docs_url VARCHAR(255) NOT NULL,
    internal_url VARCHAR(255) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS devops_health_snapshots (
    id BIGSERIAL PRIMARY KEY,
    endpoint_id INT NOT NULL REFERENCES devops_monitored_endpoints(id) ON DELETE CASCADE,
    is_online BOOLEAN NOT NULL,
    http_status INT NOT NULL DEFAULT 0,
    latency_ms INT NOT NULL DEFAULT 0,
    checked_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_devops_health_endpoint_time ON devops_health_snapshots(endpoint_id, checked_at DESC);
