-- 管理员统一配置达到指定连击数时播放的音效。请在目标数据库执行一次。
CREATE TABLE combo_sound_rules (
    combo_count INT NOT NULL,
    sound_id INT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (combo_count),
    KEY idx_combo_sound_rules_sound (sound_id),
    CONSTRAINT fk_combo_sound_rules_sound FOREIGN KEY (sound_id) REFERENCES combo_sounds(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
