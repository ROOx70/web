-- 科目下的内容目录，用于按章节/知识点选择答题范围。
-- 在目标数据库中执行一次；已有题目会保留为未分类，仍可在“全部内容”中练习。

CREATE TABLE topics (
    id INT NOT NULL AUTO_INCREMENT,
    subject_id INT NOT NULL,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(255) NOT NULL DEFAULT '',
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_topics_subject_name (subject_id, name),
    KEY idx_topics_subject_sort (subject_id, sort_order),
    CONSTRAINT fk_topics_subject FOREIGN KEY (subject_id) REFERENCES subjects(id) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE questions ADD COLUMN topic_id INT NULL AFTER subject_id;
ALTER TABLE questions ADD KEY idx_questions_topic_id (topic_id);
ALTER TABLE questions ADD CONSTRAINT fk_questions_topic FOREIGN KEY (topic_id) REFERENCES topics(id) ON UPDATE CASCADE ON DELETE SET NULL;
