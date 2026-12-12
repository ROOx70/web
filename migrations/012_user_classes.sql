-- 用户所属班级：在目标数据库中执行一次。
ALTER TABLE users ADD COLUMN class_name VARCHAR(32) NULL AFTER role;

