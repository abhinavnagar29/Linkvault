-- The original schema. IF NOT EXISTS lets databases created before migrations existed adopt this history.
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    reset_token VARCHAR(255),
    reset_token_expires TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS links (
    id SERIAL PRIMARY KEY,
    unique_id VARCHAR(10) UNIQUE NOT NULL,
    type VARCHAR(10) NOT NULL CHECK (type IN ('text', 'file')),
    content TEXT,
    file_url TEXT,
    file_name VARCHAR(255),
    file_size BIGINT,
    file_type VARCHAR(100),
    password_hash VARCHAR(255),
    expires_at TIMESTAMP NOT NULL,
    max_views INTEGER,
    is_one_time BOOLEAN DEFAULT FALSE,
    view_count INTEGER DEFAULT 0,
    download_count INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP
);
ALTER TABLE links ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id);
ALTER TABLE links ADD COLUMN IF NOT EXISTS link_name VARCHAR(255);
CREATE INDEX IF NOT EXISTS idx_expires_at ON links(expires_at);
CREATE INDEX IF NOT EXISTS idx_links_user_id ON links(user_id);
