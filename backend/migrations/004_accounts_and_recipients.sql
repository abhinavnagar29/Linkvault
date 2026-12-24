-- v1 kept emails as typed, while logins compare lowercase. Accounts that differ only by case are left alone.
UPDATE users u SET email = lower(u.email)
WHERE u.email <> lower(u.email) AND NOT EXISTS (SELECT 1 FROM users o WHERE o.id <> u.id AND lower(o.email) = lower(u.email));

-- Registering never proved that someone owns an address. Links shared by email need that proof.
ALTER TABLE users ADD COLUMN email_verified_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN google_sub VARCHAR(255) UNIQUE;
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL; -- people who only use Google have none

-- A signed token alone cannot be cancelled. Each login is a row, so logging out really ends it.
ALTER TABLE users DROP COLUMN token_version;
CREATE TABLE sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_agent VARCHAR(300),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

-- One pending confirmation per user, for a first verification or a change of address.
CREATE TABLE email_tokens (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    token_hash CHAR(64) UNIQUE NOT NULL,
    email VARCHAR(255) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);

-- A flag rather than "has recipients", so removing the last person does not make the link public.
ALTER TABLE links ADD COLUMN restricted BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE link_recipients (
    id BIGSERIAL PRIMARY KEY,
    link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL CHECK (email = lower(email)),
    max_views INTEGER CHECK (max_views > 0),
    view_count INTEGER NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ,
    last_viewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (link_id, email),
    CONSTRAINT within_view_limit CHECK (max_views IS NULL OR view_count <= max_views)
);
