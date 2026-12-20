# 个人答题网站

基于 Node.js、Express 和 MySQL 的个人答题网站。

## 运行要求

- Node.js
- MySQL

## 配置

复制 `.env.example` 为 `.env`，填写数据库连接信息，并为 `SESSION_SECRET` 设置一段随机字符串。不要把 `.env`、数据库密码或生产环境配置提交到仓库。

启动前安装依赖：

```sh
npm ci
npm start
```

服务器运行需要提供 `DB_USER`、`DB_PASSWORD`、`DB_NAME` 和 `SESSION_SECRET`。`DB_HOST` 默认是 `127.0.0.1`，`PORT` 默认是 `3000`。

用户头像和自定义音效保存在 `public/uploads/`，属于运行时数据，不纳入版本控制。

## 数据库迁移

本次学习功能需要新增收藏表和复习进度字段。部署代码后，请先备份数据库，再将 `migrations/013_learning_features.sql` 在网站使用的 MySQL 数据库中执行一次；此前迁移已完成的环境只需执行这个新文件。迁移完成后，收藏、薄弱点统计、间隔复习和备份恢复接口即可使用。

## 后续迁移

- `014_sprint_zone.sql`：高考冲刺专区（打卡、任务、笔记、择校目标）。
- `015_sprint_daily_metrics.sql`：每日状态评分、进度、学习时长。
- `016_question_types.sql`：题型字段与文本答案字段，支持单选题（含二选项）、多选题、判断题、填空题。
- `017_sprint_plans.sql`：高考冲刺「每日安排」勾选记录（`sprint_day_plans`）与「每周复盘卡」（`sprint_weekly_reviews`）。

填空题说明：`questions.question_type = 'fill'`，`answer` 保存参考答案（可含文本/公式），`accepted_answers` 保存可接受的等价答案 JSON 数组。判分会做空白、全半角、大小写与常见分隔符归一化；多选题答案按字母集合比较，顺序无关。管理端题目编辑、导入与题库备份均已支持这些题型。
