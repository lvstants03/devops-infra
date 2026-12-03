-- Migration 003: Trusted Devices & 2FA Email OTP

CREATE TABLE IF NOT EXISTS devops_trusted_devices (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES devops_users(id) ON DELETE CASCADE,
    device_token_hash VARCHAR(128) NOT NULL UNIQUE,
    device_name VARCHAR(160) NOT NULL DEFAULT 'Unknown Browser',
    ip_address VARCHAR(64),
    country VARCHAR(16) DEFAULT 'VN',
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING', -- PENDING, APPROVED, REVOKED
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    last_used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_devops_devices_user_status ON devops_trusted_devices(user_id, status);

CREATE TABLE IF NOT EXISTS devops_otp_codes (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES devops_users(id) ON DELETE CASCADE,
    device_id INT NOT NULL REFERENCES devops_trusted_devices(id) ON DELETE CASCADE,
    otp_hash VARCHAR(128) NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
