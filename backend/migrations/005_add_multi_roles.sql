-- Migration 005: Multi-Role RBAC & DEVELOPER Role Support

ALTER TABLE devops_users
  ADD COLUMN IF NOT EXISTS roles TEXT[] NOT NULL DEFAULT ARRAY['VIEWER']::TEXT[];

UPDATE devops_users
SET roles = ARRAY[role]::TEXT[]
WHERE roles IS NULL
   OR array_length(roles, 1) IS NULL
   OR (roles = ARRAY['VIEWER']::TEXT[] AND role <> 'VIEWER');
