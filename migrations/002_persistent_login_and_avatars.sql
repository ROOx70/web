-- 登录持久化与用户头像迁移（MySQL 5.7+）
-- 请先备份数据库，然后在目标数据库中执行一次。

ALTER TABLE users ADD COLUMN avatar_url VARCHAR(255) NULL AFTER role;

CREATE TABLE user_sessions (
    session_id VARCHAR(128) NOT NULL,
    session_data MEDIUMTEXT NOT NULL,
    expires_at DATETIME NOT NULL,
    PRIMARY KEY (session_id),
    KEY idx_user_sessions_expires_at (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
