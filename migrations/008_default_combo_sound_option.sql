-- 为个人连击音效偏好增加原有的系统默认音效选项。请在目标数据库执行一次。
ALTER TABLE user_preferences MODIFY combo_sound_mode ENUM('random', 'selected', 'default') NOT NULL DEFAULT 'random';
