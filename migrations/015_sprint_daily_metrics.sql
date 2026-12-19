-- 高考冲刺：为每日打卡补充状态评分、今日进度与学习时长，用于成长曲线。
-- 请在备份数据库后执行一次。
ALTER TABLE sprint_checkins
    ADD COLUMN state_score TINYINT UNSIGNED NULL COMMENT '每日状态评分 1-5' AFTER note,
    ADD COLUMN progress TINYINT UNSIGNED NULL COMMENT '今日进度自评 0-100' AFTER state_score,
    ADD COLUMN study_minutes SMALLINT UNSIGNED NULL COMMENT '学习时长（分钟）' AFTER progress;
