-- 支持填空题与二选项单选题：题型、文本答案与可接受答案。
-- 需要先备份数据库，再执行一次。
ALTER TABLE questions
    MODIFY COLUMN answer VARCHAR(1000) NOT NULL,
    ADD COLUMN question_type VARCHAR(20) NOT NULL DEFAULT 'choice' AFTER answer,
    ADD COLUMN accepted_answers TEXT NULL AFTER question_type;

UPDATE questions
SET question_type = CASE
    WHEN option_c IS NOT NULL AND TRIM(option_c) <> '' AND option_d IS NOT NULL AND TRIM(option_d) <> '' THEN 'choice'
    ELSE 'true_false'
END;

ALTER TABLE answer_records
    MODIFY COLUMN user_answer VARCHAR(1000) NULL,
    MODIFY COLUMN correct_answer VARCHAR(1000) NOT NULL;

ALTER TABLE user_wrong_answers
    MODIFY COLUMN user_answer VARCHAR(1000) NOT NULL;
