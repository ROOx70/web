-- 将题目从可练习题库中归档，而不是物理删除；所有历史成绩与原题内容继续引用同一行记录。
-- 请在目标数据库执行一次。
ALTER TABLE questions
    ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER topic_id,
    ADD KEY idx_questions_is_active (is_active),
    ADD KEY idx_questions_subject_active (subject_id, is_active),
    ADD KEY idx_questions_topic_active (topic_id, is_active);
