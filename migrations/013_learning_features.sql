-- 收藏、练习统计与间隔复习字段。请备份数据库后在目标库执行一次。
CREATE TABLE user_favorites (
    user_id INT NOT NULL,
    question_id INT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, question_id),
    KEY idx_user_favorites_question (question_id),
    CONSTRAINT fk_user_favorites_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_user_favorites_question FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE user_question_progress
    ADD COLUMN attempt_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER mastered,
    ADD COLUMN correct_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER attempt_count,
    ADD COLUMN last_attempt_at DATETIME NULL AFTER correct_count,
    ADD COLUMN next_review_at DATETIME NULL AFTER last_attempt_at,
    ADD COLUMN review_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER next_review_at,
    ADD KEY idx_progress_review_due (user_id, mastered, next_review_at);

-- 将历史考试答题统计补入进度表，让迁移前的错题也能进入复习提醒。
UPDATE user_question_progress p
JOIN (
    SELECT e.user_id, a.question_id, COUNT(*) AS attempt_count,
           SUM(a.is_correct = 1) AS correct_count, MAX(e.created_at) AS last_attempt_at
    FROM answer_records a JOIN exam_records e ON e.id = a.exam_id
    GROUP BY e.user_id, a.question_id
) history ON history.user_id = p.user_id AND history.question_id = p.question_id
SET p.attempt_count = GREATEST(p.attempt_count, history.attempt_count),
    p.correct_count = GREATEST(p.correct_count, history.correct_count),
    p.last_attempt_at = COALESCE(p.last_attempt_at, history.last_attempt_at),
    p.next_review_at = IF(p.mastered = 1, NULL, COALESCE(p.next_review_at, history.last_attempt_at));

UPDATE user_question_progress p
JOIN user_wrong_answers w ON w.user_id = p.user_id AND w.question_id = p.question_id
SET p.attempt_count = GREATEST(p.attempt_count, 1),
    p.last_attempt_at = COALESCE(p.last_attempt_at, w.created_at),
    p.next_review_at = IF(p.mastered = 1, NULL, COALESCE(p.next_review_at, w.created_at));
