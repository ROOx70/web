-- Persist the selected wrong-book card removal effect alongside other user preferences.
ALTER TABLE user_preferences ADD COLUMN wrong_answer_effect ENUM('default', 'glass') NOT NULL DEFAULT 'default' AFTER question_order;
