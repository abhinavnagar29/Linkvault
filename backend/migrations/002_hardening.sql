-- Reset tokens are stored only as hashes. Bumping token_version signs a user out everywhere.
ALTER TABLE users DROP COLUMN IF EXISTS reset_token;
ALTER TABLE users ADD COLUMN reset_token_hash CHAR(64);
ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX idx_users_reset_token_hash ON users(reset_token_hash);

-- Production wrote these columns in UTC. Storing the zone stops expiry shifting with server settings.
ALTER TABLE users
    ALTER COLUMN reset_token_expires TYPE TIMESTAMPTZ USING reset_token_expires AT TIME ZONE 'UTC',
    ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'UTC';
ALTER TABLE links
    ALTER COLUMN expires_at TYPE TIMESTAMPTZ USING expires_at AT TIME ZONE 'UTC',
    ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'UTC',
    ALTER COLUMN deleted_at TYPE TIMESTAMPTZ USING deleted_at AT TIME ZONE 'UTC';

-- storage_key: private object, reachable only through short-lived signed URLs (file_url is legacy).
-- manage_token_hash: proves who created an anonymous link, so a recipient cannot delete or claim it.
ALTER TABLE links ADD COLUMN storage_key TEXT;
ALTER TABLE links ADD COLUMN manage_token_hash CHAR(64);

-- Deleted means deleted: keep the history row, drop the shared text.
UPDATE links SET content = NULL WHERE deleted_at IS NOT NULL AND content IS NOT NULL;
DROP FUNCTION IF EXISTS cleanup_expired_links();
