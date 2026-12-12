-- 在线答题系统功能迁移（MySQL 5.7+）
-- 请先备份数据库，然后在目标数据库中执行一次。
-- 以下 ALTER TABLE 是一次性迁移，不要重复执行。

CREATE TABLE subjects (
    id INT NOT NULL AUTO_INCREMENT,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(255) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_subjects_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO subjects (name, description) VALUES ('综合', '原有题目的默认科目');

ALTER TABLE questions ADD COLUMN subject_id INT NULL AFTER id;
UPDATE questions SET subject_id = (SELECT id FROM subjects WHERE name = '综合' LIMIT 1) WHERE subject_id IS NULL;
ALTER TABLE questions MODIFY subject_id INT NOT NULL;
ALTER TABLE questions ADD KEY idx_questions_subject_id (subject_id);
ALTER TABLE questions ADD CONSTRAINT fk_questions_subject FOREIGN KEY (subject_id) REFERENCES subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE users ADD COLUMN role ENUM('user', 'admin') NOT NULL DEFAULT 'user' AFTER username;
-- 默认将原项目的 admin 账号设为管理员。若实际管理员用户名不同，请在执行前替换这里的用户名。
UPDATE users SET role = 'admin' WHERE username = 'admin';

CREATE TABLE user_question_progress (
    user_id INT NOT NULL,
    question_id INT NOT NULL,
    mastered TINYINT(1) NOT NULL DEFAULT 0,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, question_id),
    KEY idx_progress_question_id (question_id),
    CONSTRAINT fk_progress_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_progress_question FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
