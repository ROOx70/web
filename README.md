# 在线答题系统 · 重庆高职分类考试备考

面向 2027 届重庆高职分类考试的在线刷题与备考网站，使用 **Node.js + Express + MySQL** 构建，前端为原生 HTML / CSS / JavaScript。

线上站点：<http://47.108.140.73>

## 主要功能

### 刷题与考试
- 按 **科目 → 专题** 选择练习内容，支持选择题型、随机/顺序出题和抽题数量。
- 题型支持：单选题（含二选项单选题）、多选题、判断题、填空题。
- 练习模式即时判分并显示解析；考试模式整卷提交、自动判分并生成成绩记录。
- 填空题支持文本/公式作答、常见分隔符与全半角归一化，以及多个可接受答案；多选题按选项字母集合判分，与顺序无关。
- 题目收藏、进度统计、错题本、错题重练和间隔复习。
- 后台可配置试卷抽题规则（按专题/题型/数量）。

### 学习数据与高考冲刺
- **学习首页**：学习统计、成绩记录、错题复习、薄弱点分析、收藏练习。
- **状态与进度曲线**：记录每日状态（1–5）、今日进度（0–100%）和学习时长，按 7 / 14 / 30 天或全部查看趋势。
- **高考冲刺专区**（`/gaokao.html`）：
  - 考试倒计时、备考阶段目标和 12 周路线提示；
  - 日历打卡（状态评分、进度、学习时长、备注）；
  - 任务清单（科目、优先级、截止日期、完成状态）；
  - 备考随记；
  - 择校参考与目标标记；
  - **每日安排**：标准日、保底版、周六检测日、周日休息日四种清单，可逐项勾选并按日期保存；
  - **每周复盘卡**：周次切换，记录六类核心任务完成数、周测分数、最大失分类型、已清错题、待问题号与下周 3 件改进事项。

### 账号与管理
- 用户注册、登录、用户名/密码修改、头像、班级和主题偏好。
- 用户数据备份与恢复；管理员题库导入、题目编辑、批量归档/恢复、题库备份/恢复、组卷设置。
- 管理员成绩查看与导出（`/admin-scores.html`）。
- 连击音效及自定义音效规则。
- 移动端和桌面端自适应，支持日间/夜间主题。

## 当前题库

- 2027重庆高职分类考试·语数英专项：语文、英语基础练习；数学包含角的概念推广、任意角的三角函数、同角三角函数的基本关系。
- C语言专项练习。
- C语言高考冲刺。
- 计算机网络基础（按单元整理，含单选、判断、填空、多选）。

## 技术栈

- Node.js、Express 5
- MySQL（mysql2）、express-session、bcrypt
- 原生 HTML / CSS / JavaScript（无前端构建步骤）
- 生产环境使用 Nginx 反向代理与 PM2

## 快速开始

需要 Node.js 和可用的 MySQL 数据库。

```sh
npm ci
```

复制 `.env.example` 为 `.env`，并填写：

```dotenv
PORT=3000
DB_HOST=127.0.0.1
DB_USER=your_database_user
DB_PASSWORD=your_database_password
DB_NAME=your_database_name
SESSION_SECRET=replace_with_a_long_random_secret
```

`DB_HOST` 默认是 `127.0.0.1`，`PORT` 默认是 `3000`。不要把 `.env`、数据库密码或生产配置提交到仓库。

按文件编号顺序执行数据库迁移（新环境执行全部迁移；已上线环境只需执行尚未应用的迁移，执行前请先备份数据库）：

```sh
for f in migrations/*.sql; do
  mysql -h "$DB_HOST" -u "$DB_USER" -p "$DB_NAME" < "$f"
done
```

启动：

```sh
npm start
```

管理员入口为 `/admin.html`。生产环境可使用 `pm2 start server.js --name quiz-site` 启动，并让 Nginx 将 80 端口反向代理到 `127.0.0.1:3000`。

## 页面一览

| 路径 | 说明 |
| --- | --- |
| `/index.html` | 学习首页：练习、错题、成绩与学习分析 |
| `/subjects.html` | 选择科目 |
| `/topics.html` | 选择专题、题型和抽题数 |
| `/home.html` | 答题页（练习/考试） |
| `/gaokao.html` | 高考冲刺专区：打卡、曲线、任务、每日安排、每周复盘 |
| `/settings.html` | 偏好设置、数据备份等 |
| `/admin.html` | 题库管理、组卷、导入、备份与音效配置 |
| `/admin-scores.html` | 学生成绩查看/导出 |

## 数据库迁移

| 文件 | 内容 |
| --- | --- |
| `001_subjects_and_practice.sql` | 科目与答题基础表 |
| `002_persistent_login_and_avatars.sql` | 持久登录与头像 |
| `003_quiz_selection.sql` | 试卷抽题设置 |
| `004_topics.sql` | 专题 |
| `005_question_archive.sql` | 题目归档 |
| `006_user_preferences_and_combo_sounds.sql` | 用户偏好与连击音效 |
| `007_combo_sound_rules.sql` | 音效规则 |
| `008_default_combo_sound_option.sql` | 默认连击音效选项 |
| `009_instant_wrong_answers.sql` | 即时判错/错题记录 |
| `010_unicode_usernames.sql` | Unicode 用户名 |
| `011_wrong_answer_effect.sql` | 错题答题效果 |
| `012_user_classes.sql` | 用户班级 |
| `013_learning_features.sql` | 收藏、学习进度、错题复习与间隔复习 |
| `014_sprint_zone.sql` | 高考冲刺专区：打卡、任务、笔记、择校目标 |
| `015_sprint_daily_metrics.sql` | 每日状态评分、进度、学习时长 |
| `016_question_types.sql` | 题型、文本答案与多答案字段（填空/多选/判断） |
| `017_sprint_plans.sql` | 每日安排勾选与每周复盘卡 |

填空题的数据约定：`questions.question_type = 'fill'`；`answer` 保存参考答案；`accepted_answers` 保存可接受的等价答案 JSON 数组。具体迁移内容以各 SQL 文件为准。

## 项目结构

```text
server.js                  Express 服务：认证、题库、答题、错题、冲刺专区与管理员 API
migrations/                按编号顺序执行的 MySQL 迁移
public/
  index.html / subjects.html / topics.html / home.html   刷题主流程
  gaokao.html / gaokao.js / gaokao.css                   高考冲刺专区
  admin.html / admin.js / admin-import.js                管理员题库后台
  admin-scores.html / settings.html / user-settings.html 成绩、设置与账号
  learning-tools.js / quiz-effects.js / quiz-sound.js    学习工具与音效
  sprint-colleges.js / styles/                            择校数据与主题样式
```

用户头像和自定义音效保存在 `public/uploads/`，属于运行时数据，不纳入版本控制。
