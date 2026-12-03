-- Migration 004: Strict IP Whitelist & Separate Game Email OTP Gate

CREATE TABLE IF NOT EXISTS devops_allowed_ips (
    id SERIAL PRIMARY KEY,
    ip_address VARCHAR(80) NOT NULL UNIQUE,
    label VARCHAR(120) NOT NULL DEFAULT 'Approved IP',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(64) DEFAULT 'system',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS devops_game_whitelist (
    id SERIAL PRIMARY KEY,
    email VARCHAR(150) NOT NULL UNIQUE,
    note VARCHAR(160) DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS devops_game_otps (
    id SERIAL PRIMARY KEY,
    email VARCHAR(150) NOT NULL,
    ip_address VARCHAR(80) NOT NULL,
    otp_hash VARCHAR(128) NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS devops_game_sessions (
    id SERIAL PRIMARY KEY,
    email VARCHAR(150) NOT NULL,
    session_token_hash VARCHAR(128) NOT NULL UNIQUE,
    bound_ip VARCHAR(80) NOT NULL,
    user_agent TEXT,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    last_used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_devops_game_sessions_hash ON devops_game_sessions(session_token_hash);

-- Seed initial approved IPs (Admin host IPv4, IPv6 & localhost)
INSERT INTO devops_allowed_ips (ip_address, label, created_by) VALUES
    ('117.5.143.135', 'Admin Primary IPv4', 'system'),
    ('2402:800:63a6:8b08:', 'Admin Primary IPv6 (/64 Prefix)', 'system'),
    ('127.0.0.1', 'Localhost IPv4', 'system'),
    ('::1', 'Localhost IPv6', 'system')
ON CONFLICT (ip_address) DO NOTHING;

-- Seed initial allowed game tester emails
INSERT INTO devops_game_whitelist (email, note) VALUES
    ('lvstants@gmail.com', 'Owner / Super Admin'),
    ('lyvanmy357@gmail.com', 'Team Member'),
    ('nguyenminhtrung18072004@gmail.com', 'Team Member'),
    ('huuthong312004@gmail.com', 'Team Member')
ON CONFLICT (email) DO NOTHING;
