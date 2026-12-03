-- Migration 006: Tester Self-Registration & IP Approval Queue

CREATE TABLE IF NOT EXISTS devops_game_access_requests (
    id SERIAL PRIMARY KEY,
    email VARCHAR(150) NOT NULL,
    tester_name VARCHAR(120) DEFAULT '',
    note VARCHAR(255) DEFAULT '',
    client_ip VARCHAR(80) NOT NULL,
    ipv4 VARCHAR(80) DEFAULT '',
    ipv6 VARCHAR(80) DEFAULT '',
    user_agent TEXT DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING', -- PENDING | APPROVED | REJECTED
    reviewed_by VARCHAR(64),
    reviewed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_devops_game_access_requests_status
  ON devops_game_access_requests(status, created_at DESC);
