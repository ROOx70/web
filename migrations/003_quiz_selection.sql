-- Per-subject quiz configuration: random count, all questions, or manually selected questions.
-- Run once against the existing quiz database.

CREATE TABLE subject_quiz_settings (
    subject_id INT NOT NULL,
    selection_mode ENUM('random', 'all', 'selected') NOT NULL DEFAULT 'random',
    question_count INT NOT NULL DEFAULT 10,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (subject_id),
    CONSTRAINT fk_quiz_settings_subject FOREIGN KEY (subject_id)
        REFERENCES subjects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE subject_quiz_questions (
    subject_id INT NOT NULL,
    question_id INT NOT NULL,
    PRIMARY KEY (subject_id, question_id),
    KEY idx_subject_quiz_question (question_id),
    CONSTRAINT fk_quiz_questions_subject FOREIGN KEY (subject_id)
        REFERENCES subjects(id) ON DELETE CASCADE,
    CONSTRAINT fk_quiz_questions_question FOREIGN KEY (question_id)
        REFERENCES questions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
