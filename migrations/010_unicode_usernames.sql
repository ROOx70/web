-- 允许用户名使用中文及其他 Unicode 字母和数字；保留现有唯一索引。
ALTER TABLE users MODIFY username VARCHAR(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL;
