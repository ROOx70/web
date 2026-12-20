-- 高考冲刺：每日安排清单与每周复盘卡（依据《重庆高职分类考试备考与择校手册 2027》第2章）。
-- 请在备份数据库后执行一次。
CREATE TABLE IF NOT EXISTS sprint_day_plans (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  plan_date DATE NOT NULL,
  plan_type ENUM('standard','minimum','saturday','sunday') NOT NULL,
  checked_keys TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_sprint_day_plans_user_date_type (user_id, plan_date, plan_type),
  CONSTRAINT fk_sprint_day_plans_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sprint_weekly_reviews (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  week_start DATE NOT NULL,
  plan_completed TINYINT UNSIGNED NULL COMMENT '六类核心任务完成数 0-36',
  chinese_score SMALLINT UNSIGNED NULL COMMENT '语文周测 0-150',
  math_score SMALLINT UNSIGNED NULL COMMENT '数学周测 0-120',
  english_score SMALLINT UNSIGNED NULL COMMENT '英语周测 0-100',
  professional_score SMALLINT UNSIGNED NULL COMMENT '专业周测 0-380',
  biggest_loss_type ENUM('A','B','C') NULL COMMENT 'A知识不会/B会但做错/C审题表达时间',
  wrongs_cleared SMALLINT UNSIGNED NULL COMMENT '已清错题数',
  remaining_questions VARCHAR(500) NULL COMMENT '仍不会、需问老师的题号',
  next_week_1 VARCHAR(300) NULL,
  next_week_2 VARCHAR(300) NULL,
  next_week_3 VARCHAR(300) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_sprint_weekly_reviews_user_week (user_id, week_start),
  CONSTRAINT fk_sprint_weekly_reviews_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
