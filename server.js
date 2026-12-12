const express = require("express");
const path = require("path");
const fs = require("fs/promises");
const { randomUUID } = require("crypto");
const mysql = require("mysql2/promise");
const bcrypt = require("bcrypt");
const session = require("express-session");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ALLOWED_CLASSES = ["24级计算机", "24级3D班", "25级计算机"];

// ====================
// MySQL 数据库
// ====================
const requiredEnvironment = ["DB_USER", "DB_PASSWORD", "DB_NAME", "SESSION_SECRET"];
const missingEnvironment = requiredEnvironment.filter(name => !process.env[name]);
if (missingEnvironment.length) {
    throw new Error("Missing required environment variables: " + missingEnvironment.join(", "));
}

const db = mysql.createPool({
    host: process.env.DB_HOST || "127.0.0.1",
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// Sessions are stored in MySQL so a browser refresh or server restart does not erase login state.
class MySQLSessionStore extends session.Store {
    constructor(pool) { super(); this.pool = pool; }
    get(sid, callback) {
        this.pool.query("SELECT session_data FROM user_sessions WHERE session_id = ? AND expires_at > NOW() LIMIT 1", [sid])
            .then(([rows]) => callback(null, rows.length ? JSON.parse(rows[0].session_data) : null))
            .catch(callback);
    }
    set(sid, sessionData, callback = () => {}) {
        const fallbackExpiry = Date.now() + 30 * 24 * 60 * 60 * 1000;
        const expiresAt = sessionData.cookie?.expires ? new Date(sessionData.cookie.expires) : new Date(fallbackExpiry);
        this.pool.query(
            `INSERT INTO user_sessions (session_id, session_data, expires_at) VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE session_data = VALUES(session_data), expires_at = VALUES(expires_at)`,
            [sid, JSON.stringify(sessionData), expiresAt]
        ).then(() => callback(null)).catch(callback);
    }
    destroy(sid, callback = () => {}) {
        this.pool.query("DELETE FROM user_sessions WHERE session_id = ?", [sid]).then(() => callback(null)).catch(callback);
    }
    touch(sid, sessionData, callback = () => {}) {
        const fallbackExpiry = Date.now() + 30 * 24 * 60 * 60 * 1000;
        const expiresAt = sessionData.cookie?.expires ? new Date(sessionData.cookie.expires) : new Date(fallbackExpiry);
        this.pool.query("UPDATE user_sessions SET expires_at = ? WHERE session_id = ?", [expiresAt, sid])
            .then(() => callback(null)).catch(callback);
    }
}
const sessionStore = new MySQLSessionStore(db);
const sessionCleanupTimer = setInterval(() => {
    db.query("DELETE FROM user_sessions WHERE expires_at <= NOW()").catch(error => console.error("清理过期登录会话失败：", error));
}, 24 * 60 * 60 * 1000);
sessionCleanupTimer.unref();

// ====================
// 基础中间件
// ====================
app.use(express.json({ limit: "15mb" }));

app.use(express.static(path.join(__dirname, "public")));

// ====================
// 登录状态
// ====================
app.use(session({
    store: sessionStore,
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
        maxAge: 30 * 24 * 60 * 60 * 1000,
        httpOnly: true,
        sameSite: "lax"
    }
}));

// ====================
// 测试 API
// ====================
app.get("/api/test", (req, res) => {
    res.json({
        success: true,
        message: "答题网站后端运行正常！"
    });
});

// ====================
// MySQL 测试
// ====================
app.get("/api/db-test", async (req, res) => {
    try {
        const [rows] = await db.query("SELECT 1 AS result");

        res.json({
            success: true,
            message: "MySQL连接成功",
            data: rows
        });
    } catch (error) {
        console.error("MySQL连接失败：", error);

        res.status(500).json({
            success: false,
            message: "MySQL连接失败"
        });
    }
});

// ====================
// 用户列表测试
// ====================
app.get("/api/users", async (req, res) => {
    try {
        const [rows] = await db.query(
            "SELECT id, username, created_at FROM users"
        );

        res.json({
            success: true,
            data: rows
        });
    } catch (error) {
        console.error("查询用户失败：", error);

        res.status(500).json({
            success: false,
            message: "查询用户失败"
        });
    }
});

// ====================
// 用户登录
// ====================
app.post("/api/login", async (req, res) => {
    try {
        const username = String(req.body.username || "").normalize("NFC").trim();
        const password = String(req.body.password || "");
        const className = String(req.body.class_name || "").trim();

        if (!username || !password || !ALLOWED_CLASSES.includes(className)) {
            return res.status(400).json({
                success: false,
                message: "请输入用户名、密码并选择班级"
            });
        }

        const [rows] = await db.query(
            "SELECT id, username, password, role, avatar_url, class_name FROM users WHERE username = ? LIMIT 1",
            [username]
        );

        if (rows.length === 0) {
            return res.status(401).json({
                success: false,
                message: "用户名或密码错误"
            });
        }

        const user = rows[0];

        const passwordCorrect = await bcrypt.compare(
            password,
            user.password
        );

        if (!passwordCorrect) {
            return res.status(401).json({
                success: false,
                message: "用户名或密码错误"
            });
        }

        // Treat the class selected on this login as the persisted value. This also
        // repairs accounts created before the class field was introduced.
        await db.query("UPDATE users SET class_name = ? WHERE id = ?", [className, user.id]);

        // 保存登录状态
        req.session.user = {
            id: user.id,
            username: user.username,
            role: user.role || "user",
            avatar_url: user.avatar_url || null,
            class_name: className
        };

        res.json({
            success: true,
            message: "登录成功",
            user: {
                id: user.id,
                username: user.username,
                role: user.role || "user",
                avatar_url: user.avatar_url || null,
                class_name: className
            }
        });

    } catch (error) {
        console.error("登录失败：", error);

        res.status(500).json({
            success: false,
            message: "服务器内部错误"
        });
    }
});

// ====================
// 用户注册
// ====================
app.post("/api/register", async (req, res) => {
    try {
        const username = String(req.body.username || "").normalize("NFC").trim();
        const password = String(req.body.password || "");
        const className = String(req.body.class_name || "").trim();
        if (!ALLOWED_CLASSES.includes(className)) return res.status(400).json({ success: false, message: "请选择有效班级" });
        if (!/^[\p{L}\p{N}_]{3,50}$/u.test(username)) {
            return res.status(400).json({ success: false, message: "用户名需为3至50个中英文、数字或下划线" });
        }
        if (password.length < 6 || password.length > 72) {
            return res.status(400).json({ success: false, message: "密码长度需为6至72位" });
        }
        const [existing] = await db.query("SELECT id FROM users WHERE username = ? LIMIT 1", [username]);
        if (existing.length) return res.status(409).json({ success: false, message: "用户名已被注册" });
        const hash = await bcrypt.hash(password, 10);
        const [created] = await db.query("INSERT INTO users (username, password, class_name) VALUES (?, ?, ?)", [username, hash, className]);
        req.session.user = { id: created.insertId, username, role: "user", avatar_url: null, class_name: className };
        res.status(201).json({ success: true, message: "注册成功", user: req.session.user });
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ success: false, message: "用户名已被注册" });
        console.error("注册失败：", error);
        res.status(500).json({ success: false, message: "注册失败，请稍后重试" });
    }
});

// ====================
// 获取当前登录用户
// ====================
app.get("/api/me", async (req, res) => {
    if (!req.session.user) {
        return res.status(401).json({
            success: false,
            message: "未登录"
        });
    }

    try {
        const [rows] = await db.query("SELECT role, avatar_url, class_name FROM users WHERE id = ? LIMIT 1", [req.session.user.id]);
        if (rows.length) {
            req.session.user.role = rows[0].role || "user";
            req.session.user.avatar_url = rows[0].avatar_url || null;
            if (rows[0].class_name) req.session.user.class_name = rows[0].class_name;
            else if (req.session.user.class_name) await db.query("UPDATE users SET class_name = ? WHERE id = ?", [req.session.user.class_name, req.session.user.id]);
            else req.session.user.class_name = null;
        }
        res.json({ success: true, user: req.session.user });
    } catch (error) {
        console.error("读取当前用户失败：", error);
        res.status(500).json({ success: false, message: "读取用户信息失败，请确认数据库迁移已执行" });
    }
});
// ====================
// 登录验证中间件
// ====================
function requireLogin(req, res, next) {
    if (!req.session.user) {
        return res.status(401).json({
            success: false,
            message: "请先登录"
        });
    }

    next();
}

async function requireAdmin(req, res, next) {
    if (!req.session.user) return res.status(401).json({ success: false, message: "请先登录" });
    try {
        const [rows] = await db.query("SELECT role FROM users WHERE id = ? LIMIT 1", [req.session.user.id]);
        if (!rows.length || rows[0].role !== "admin") return res.status(403).json({ success: false, message: "需要管理员权限" });
        req.session.user.role = rows[0].role;
        next();
    } catch (error) {
        console.error("验证管理员权限失败：", error);
        res.status(500).json({ success: false, message: "管理员验证失败，请确认数据库迁移已执行" });
    }
}

function validateQuestion(body) {
    const question = String(body.question || "").trim();
    const options = ["option_a", "option_b", "option_c", "option_d"].map(key => String(body[key] || "").trim());
    const answer = String(body.answer || "").toUpperCase();
    const subjectId = Number(body.subject_id);
    const topicId = body.topic_id === "" || body.topic_id === null || body.topic_id === undefined ? null : Number(body.topic_id);
    const hasC = Boolean(options[2]);
    const hasD = Boolean(options[3]);
    const isTrueFalse = !hasC && !hasD;
    if (!question || !options[0] || !options[1] || hasC !== hasD || !(isTrueFalse ? ["A", "B"] : ["A", "B", "C", "D"]).includes(answer) || !Number.isInteger(subjectId) || subjectId < 1) return null;
    if (topicId !== null && (!Number.isInteger(topicId) || topicId < 1)) return null;
    return { question, option_a: options[0], option_b: options[1], option_c: options[2], option_d: options[3], answer, explanation: String(body.explanation || "").trim(), subject_id: subjectId, topic_id: topicId };
}

app.get("/api/admin/subjects/:id/quiz-settings", requireAdmin, async (req, res) => {
    try {
        const subjectId = Number(req.params.id);
        if (!Number.isInteger(subjectId) || subjectId < 1) return res.status(400).json({ success: false, message: "科目编号无效" });
        const [subjects] = await db.query("SELECT id FROM subjects WHERE id = ? LIMIT 1", [subjectId]);
        if (!subjects.length) return res.status(404).json({ success: false, message: "科目不存在" });
        const [settings] = await db.query("SELECT selection_mode, question_count FROM subject_quiz_settings WHERE subject_id = ? LIMIT 1", [subjectId]);
        const [selected] = await db.query(
            `SELECT selected.question_id FROM subject_quiz_questions selected
             JOIN questions q ON q.id = selected.question_id AND q.subject_id = selected.subject_id
             WHERE selected.subject_id = ? ORDER BY selected.question_id`,
            [subjectId]
        );
        const current = settings[0] || { selection_mode: "random", question_count: 10 };
        res.json({ success: true, data: { selection_mode: current.selection_mode, question_count: current.question_count, question_ids: selected.map(row => Number(row.question_id)) } });
    } catch (error) {
        console.error("读取科目出题设置失败：", error);
        res.status(500).json({ success: false, message: "读取出题设置失败，请确认已执行 migrations/003_quiz_selection.sql" });
    }
});

app.put("/api/admin/subjects/:id/quiz-settings", requireAdmin, async (req, res) => {
    const subjectId = Number(req.params.id);
    const mode = String(req.body.selection_mode || "");
    const questionCount = Number(req.body.question_count);
    const rawIds = req.body.question_ids;
    if (!Number.isInteger(subjectId) || subjectId < 1 || !["random", "all", "selected"].includes(mode)) {
        return res.status(400).json({ success: false, message: "科目编号或出题方式无效" });
    }
    if (!Number.isInteger(questionCount) || questionCount < 1 || questionCount > 1000) {
        return res.status(400).json({ success: false, message: "随机题数需为 1 至 1000 的整数" });
    }
    if (!Array.isArray(rawIds) || rawIds.some(id => !Number.isInteger(Number(id)) || Number(id) < 1)) {
        return res.status(400).json({ success: false, message: "手动选题列表格式无效" });
    }
    const questionIds = [...new Set(rawIds.map(Number))];
    if (mode === "selected" && !questionIds.length) {
        return res.status(400).json({ success: false, message: "手动选题模式至少要勾选一道题" });
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [subjects] = await connection.query("SELECT id FROM subjects WHERE id = ? LIMIT 1", [subjectId]);
        if (!subjects.length) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: "科目不存在" });
        }
        if (questionIds.length) {
            const placeholders = questionIds.map(() => "?").join(",");
            const [validQuestions] = await connection.query(
                `SELECT id FROM questions WHERE subject_id = ? AND id IN (${placeholders})`,
                [subjectId, ...questionIds]
            );
            if (validQuestions.length !== questionIds.length) {
                await connection.rollback();
                return res.status(400).json({ success: false, message: "所选题目中有题目不属于当前科目，请刷新后重试" });
            }
        }
        await connection.query(
            `INSERT INTO subject_quiz_settings (subject_id, selection_mode, question_count)
             VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE selection_mode = VALUES(selection_mode), question_count = VALUES(question_count)`,
            [subjectId, mode, questionCount]
        );
        await connection.query("DELETE FROM subject_quiz_questions WHERE subject_id = ?", [subjectId]);
        for (const questionId of questionIds) {
            await connection.query("INSERT INTO subject_quiz_questions (subject_id, question_id) VALUES (?, ?)", [subjectId, questionId]);
        }
        await connection.commit();
        res.json({ success: true, message: "出题设置已保存" });
    } catch (error) {
        if (connection) await connection.rollback().catch(() => {});
        console.error("保存科目出题设置失败：", error);
        res.status(500).json({ success: false, message: "保存出题设置失败，请确认已执行 migrations/003_quiz_selection.sql" });
    } finally {
        if (connection) connection.release();
    }
});

app.get("/api/profile", requireLogin, async (req, res) => {
    try {
        const [rows] = await db.query("SELECT id, username, role, avatar_url FROM users WHERE id = ? LIMIT 1", [req.session.user.id]);
        if (!rows.length) return res.status(404).json({ success: false, message: "用户不存在" });
        req.session.user = { ...req.session.user, ...rows[0], role: rows[0].role || "user", avatar_url: rows[0].avatar_url || null };
        res.json({ success: true, user: req.session.user });
    } catch (error) {
        console.error("读取用户设置失败：", error);
        res.status(500).json({ success: false, message: "读取用户设置失败" });
    }
});

app.post("/api/profile/avatar", requireLogin, async (req, res) => {
    let savedPath;
    try {
        const dataUrl = String(req.body.data_url || "");
        const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
        if (!match) return res.status(400).json({ success: false, message: "请选择 PNG、JPG 或 WebP 图片" });
        const mime = match[1];
        const image = Buffer.from(match[2], "base64");
        if (!image.length || image.length > 2 * 1024 * 1024) return res.status(413).json({ success: false, message: "头像图片不能超过 2 MB" });
        const validSignature = mime === "image/png"
            ? image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
            : mime === "image/jpeg"
                ? image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff
                : image.toString("ascii", 0, 4) === "RIFF" && image.toString("ascii", 8, 12) === "WEBP";
        if (!validSignature) return res.status(400).json({ success: false, message: "图片内容与文件类型不匹配" });

        const [users] = await db.query("SELECT avatar_url FROM users WHERE id = ? LIMIT 1", [req.session.user.id]);
        if (!users.length) return res.status(404).json({ success: false, message: "用户不存在" });
        const extension = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[mime];
        const avatarDirectory = path.join(__dirname, "public", "uploads", "avatars");
        await fs.mkdir(avatarDirectory, { recursive: true });
        const filename = `user-${req.session.user.id}-${randomUUID()}.${extension}`;
        savedPath = path.join(avatarDirectory, filename);
        await fs.writeFile(savedPath, image, { flag: "wx" });
        const avatarUrl = `/uploads/avatars/${filename}`;
        try {
            await db.query("UPDATE users SET avatar_url = ? WHERE id = ?", [avatarUrl, req.session.user.id]);
        } catch (error) {
            await fs.unlink(savedPath).catch(() => {});
            savedPath = null;
            throw error;
        }

        const oldAvatar = users[0].avatar_url;
        if (oldAvatar && oldAvatar.startsWith("/uploads/avatars/")) {
            const oldFilename = path.basename(oldAvatar);
            if (oldFilename !== filename) await fs.unlink(path.join(avatarDirectory, oldFilename)).catch(() => {});
        }
        req.session.user.avatar_url = avatarUrl;
        res.json({ success: true, avatar_url: avatarUrl });
    } catch (error) {
        console.error("保存头像失败：", error);
        res.status(500).json({ success: false, message: "头像上传失败，请稍后重试" });
    }
});

app.put("/api/profile/username", requireLogin, async (req, res) => {
    const username = String(req.body.username || "").trim();
    if (!/^[\p{L}\p{N}_]{3,50}$/u.test(username)) {
        return res.status(400).json({ success: false, message: "用户名需为3至50个中英文、数字或下划线" });
    }
    try {
        const [result] = await db.query("UPDATE users SET username = ? WHERE id = ?", [username, req.session.user.id]);
        if (!result.affectedRows) return res.status(404).json({ success: false, message: "用户不存在" });
        req.session.user.username = username;
        res.json({ success: true, user: { ...req.session.user } });
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ success: false, message: "该用户名已被使用" });
        console.error("修改用户名失败：", error);
        res.status(500).json({ success: false, message: "修改用户名失败" });
    }
});

app.put("/api/profile/password", requireLogin, async (req, res) => {
    const currentPassword = String(req.body.current_password || "");
    const newPassword = String(req.body.new_password || "");
    if (newPassword.length < 6 || newPassword.length > 72) {
        return res.status(400).json({ success: false, message: "新密码长度需为6至72位" });
    }
    try {
        const [rows] = await db.query("SELECT password FROM users WHERE id = ? LIMIT 1", [req.session.user.id]);
        if (!rows.length) return res.status(404).json({ success: false, message: "用户不存在" });
        if (!await bcrypt.compare(currentPassword, rows[0].password)) {
            return res.status(401).json({ success: false, message: "当前密码不正确" });
        }
        const hash = await bcrypt.hash(newPassword, 10);
        await db.query("UPDATE users SET password = ? WHERE id = ?", [hash, req.session.user.id]);
        res.json({ success: true, message: "密码已更新" });
    } catch (error) {
        console.error("修改密码失败：", error);
        res.status(500).json({ success: false, message: "修改密码失败" });
    }
});

app.delete("/api/account", requireLogin, async (req, res) => {
    let connection;
    let transactionStarted = false;
    let avatarUrl = null;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        transactionStarted = true;

        const [users] = await connection.query("SELECT password, avatar_url FROM users WHERE id = ? LIMIT 1", [req.session.user.id]);
        if (!users.length) {
            await connection.rollback();
            transactionStarted = false;
            return res.status(404).json({ success: false, message: "用户不存在" });
        }
        if (!await bcrypt.compare(String(req.body.current_password || ""), users[0].password)) {
            await connection.rollback();
            transactionStarted = false;
            return res.status(401).json({ success: false, message: "当前密码不正确，账号尚未注销" });
        }
        avatarUrl = users[0].avatar_url;

        // Remove the user's answer history before exams so foreign-key installations also work.
        await connection.query(
            `DELETE ar FROM answer_records ar
             INNER JOIN exam_records er ON er.id = ar.exam_id
             WHERE er.user_id = ?`,
            [req.session.user.id]
        );
        await connection.query("DELETE FROM exam_records WHERE user_id = ?", [req.session.user.id]);
        await connection.query("DELETE FROM user_question_progress WHERE user_id = ?", [req.session.user.id]);
        await connection.query("DELETE FROM user_wrong_answers WHERE user_id = ?", [req.session.user.id]);
        await connection.query("DELETE FROM user_preferences WHERE user_id = ?", [req.session.user.id]);

        // Revoke every remembered login session belonging to this account.
        const [sessions] = await connection.query("SELECT session_id, session_data FROM user_sessions");
        const sessionIds = new Set([req.sessionID]);
        for (const row of sessions) {
            try {
                const stored = JSON.parse(row.session_data);
                if (String(stored.user?.id) === String(req.session.user.id)) sessionIds.add(row.session_id);
            } catch (_) { /* Ignore malformed session rows; they are removed by the expiry cleanup. */ }
        }
        const sessionIdList = [...sessionIds].filter(Boolean);
        if (sessionIdList.length) {
            await connection.query(
                `DELETE FROM user_sessions WHERE session_id IN (${sessionIdList.map(() => "?").join(",")})`,
                sessionIdList
            );
        }
        await connection.query("DELETE FROM users WHERE id = ?", [req.session.user.id]);
        await connection.commit();
        transactionStarted = false;
        connection.release();
        connection = null;

        if (avatarUrl && avatarUrl.startsWith("/uploads/avatars/")) {
            const avatarPath = path.join(__dirname, "public", "uploads", "avatars", path.basename(avatarUrl));
            await fs.unlink(avatarPath).catch(() => {});
        }
        req.session.destroy(error => {
            if (error) return res.status(500).json({ success: false, message: "账号数据已删除，但清理当前登录状态失败，请重新打开首页" });
            res.clearCookie("connect.sid", { path: "/" });
            res.json({ success: true, message: "账号及相关数据已注销" });
        });
    } catch (error) {
        if (connection && transactionStarted) await connection.rollback().catch(() => {});
        console.error("注销账号失败：", error);
        res.status(500).json({ success: false, message: "注销账号失败，数据未完成删除" });
    } finally {
        if (connection) connection.release();
    }
});

app.post("/api/logout", requireLogin, (req, res) => {
    req.session.destroy(error => {
        if (error) return res.status(500).json({ success: false, message: "退出登录失败" });
        res.clearCookie("connect.sid", { path: "/" });
        res.json({ success: true, message: "已退出登录" });
    });
});
// ====================
// 获取随机题目
// ====================
// 用户答题顺序与连击音效设置。
app.get("/api/user/preferences", requireLogin, async (req, res) => {
    try {
        const [rows] = await db.query("SELECT question_order, combo_sound_mode, combo_sound_id, wrong_answer_effect FROM user_preferences WHERE user_id = ? LIMIT 1", [req.session.user.id]);
        const [sounds] = await db.query("SELECT id, name, file_name, content_type FROM combo_sounds ORDER BY name, id");
        const [comboSoundRules] = await db.query("SELECT combo_count, sound_id FROM combo_sound_rules ORDER BY combo_count");
        const current = rows[0] || { question_order: "sequential", combo_sound_mode: "random", combo_sound_id: null, wrong_answer_effect: "default" };
        res.json({ success: true, data: { question_order: current.question_order, combo_sound_mode: current.combo_sound_mode, combo_sound_id: current.combo_sound_id, wrong_answer_effect: current.wrong_answer_effect || "default", combo_sound_rules: comboSoundRules.map(rule => ({ combo_count: Number(rule.combo_count), sound_id: Number(rule.sound_id) })), sounds: sounds.map(sound => ({ id: Number(sound.id), name: sound.name, url: "/uploads/combo-sounds/" + encodeURIComponent(sound.file_name), content_type: sound.content_type })) } });
    } catch (error) { console.error("读取用户偏好失败：", error); res.status(500).json({ success: false, message: "读取用户设置失败，请确认已执行 migrations/006_user_preferences_and_combo_sounds.sql 和 migrations/007_combo_sound_rules.sql" }); }
});
app.put("/api/user/preferences", requireLogin, async (req, res) => {
    const questionOrder = String(req.body.question_order || "");
    const wrongAnswerEffect = String(req.body.wrong_answer_effect || "default");
    const soundMode = String(req.body.combo_sound_mode || "");
    const soundId = req.body.combo_sound_id === null || req.body.combo_sound_id === "" || req.body.combo_sound_id === undefined ? null : Number(req.body.combo_sound_id);
    if (!["sequential", "random"].includes(questionOrder) || !["default", "glass"].includes(wrongAnswerEffect) || !["random", "selected", "default"].includes(soundMode) || (soundMode === "selected" && (!Number.isInteger(soundId) || soundId < 1))) return res.status(400).json({ success: false, message: "答题顺序或连击音效设置无效" });
    try {
        if (soundMode === "selected") { const [sounds] = await db.query("SELECT id FROM combo_sounds WHERE id = ? LIMIT 1", [soundId]); if (!sounds.length) return res.status(400).json({ success: false, message: "所选连击音效不存在" }); }
        await db.query("INSERT INTO user_preferences (user_id, question_order, wrong_answer_effect, combo_sound_mode, combo_sound_id) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE question_order = VALUES(question_order), wrong_answer_effect = VALUES(wrong_answer_effect), combo_sound_mode = VALUES(combo_sound_mode), combo_sound_id = VALUES(combo_sound_id)", [req.session.user.id, questionOrder, wrongAnswerEffect, soundMode, soundMode === "selected" ? soundId : null]);
        res.json({ success: true, message: "用户设置已保存" });
    } catch (error) { console.error("保存用户偏好失败：", error); res.status(500).json({ success: false, message: "保存用户设置失败，请确认数据库迁移已执行" }); }
});
app.get("/api/admin/combo-sound-rules", requireAdmin, async (_req, res) => {
    try { const [rows] = await db.query("SELECT r.combo_count, r.sound_id, s.name AS sound_name FROM combo_sound_rules r JOIN combo_sounds s ON s.id = r.sound_id ORDER BY r.combo_count"); res.json({ success: true, data: rows.map(row => ({ combo_count: Number(row.combo_count), sound_id: Number(row.sound_id), sound_name: row.sound_name })) }); }
    catch (error) { console.error("读取连击音效规则失败：", error); res.status(500).json({ success: false, message: "读取连击规则失败，请确认已执行 migrations/007_combo_sound_rules.sql" }); }
});
app.put("/api/admin/combo-sound-rules", requireAdmin, async (req, res) => {
    const rawRules = req.body.rules;
    if (!Array.isArray(rawRules) || rawRules.length > 500) return res.status(400).json({ success: false, message: "连击规则格式无效" });
    const rules = rawRules.map(rule => ({ combo_count: Number(rule.combo_count), sound_id: Number(rule.sound_id) }));
    if (rules.some(rule => !Number.isInteger(rule.combo_count) || rule.combo_count < 2 || rule.combo_count > 1000 || !Number.isInteger(rule.sound_id) || rule.sound_id < 1) || new Set(rules.map(rule => rule.combo_count)).size !== rules.length) return res.status(400).json({ success: false, message: "连击次数需为 2 至 1000 的整数，且不能重复；请选择有效音效" });
    let connection;
    try {
        connection = await db.getConnection(); await connection.beginTransaction();
        const ids = [...new Set(rules.map(rule => rule.sound_id))];
        if (ids.length) { const [found] = await connection.query("SELECT id FROM combo_sounds WHERE id IN (" + ids.map(() => "?").join(",") + ")", ids); if (found.length !== ids.length) { await connection.rollback(); return res.status(400).json({ success: false, message: "规则中包含不存在的音效" }); } }
        await connection.query("DELETE FROM combo_sound_rules");
        for (const rule of rules) await connection.query("INSERT INTO combo_sound_rules (combo_count, sound_id) VALUES (?, ?)", [rule.combo_count, rule.sound_id]);
        await connection.commit(); res.json({ success: true, message: "连击音效规则已保存" });
    } catch (error) { if (connection) await connection.rollback().catch(() => {}); console.error("保存连击音效规则失败：", error); res.status(500).json({ success: false, message: "保存连击规则失败，请确认数据库迁移已执行" }); }
    finally { if (connection) connection.release(); }
});
app.get("/api/admin/combo-sounds", requireAdmin, async (_req, res) => {
    try { const [sounds] = await db.query("SELECT id, name, file_name, content_type, created_at FROM combo_sounds ORDER BY created_at DESC, id DESC"); res.json({ success: true, data: sounds.map(sound => ({ ...sound, id: Number(sound.id), url: "/uploads/combo-sounds/" + encodeURIComponent(sound.file_name) })) }); }
    catch (error) { console.error("读取连击音效失败：", error); res.status(500).json({ success: false, message: "读取音效库失败，请确认数据库迁移已执行" }); }
});
app.post("/api/admin/combo-sounds", requireAdmin, async (req, res) => {
    const name = String(req.body.name || "").trim();
    const originalName = String(req.body.file_name || "").trim();
    const dataUrl = String(req.body.data_url || "");
    const match = dataUrl.match(/^data:(audio\/(?:mpeg|wav|x-wav|ogg|mp4|aac|webm));base64,([A-Za-z0-9+/=]+)$/i);
    const extension = path.extname(originalName).toLowerCase();
    const allowed = new Set([".mp3", ".wav", ".ogg", ".m4a", ".aac", ".webm"]);
    if (!name || name.length > 80 || !match || !allowed.has(extension)) return res.status(400).json({ success: false, message: "请填写 1 至 80 字的音效名称，并选择 MP3、WAV、OGG、M4A、AAC 或 WebM 音频" });
    const audio = Buffer.from(match[2], "base64");
    if (!audio.length || audio.length > 10 * 1024 * 1024) return res.status(400).json({ success: false, message: "音频文件不能为空且不能超过 10 MB" });
    const contentType = match[1].toLowerCase();
    const fileName = randomUUID() + extension;
    const directory = path.join(__dirname, "public", "uploads", "combo-sounds");
    const filePath = path.join(directory, fileName);
    try {
        await fs.mkdir(directory, { recursive: true });
        await fs.writeFile(filePath, audio, { flag: "wx" });
        const [result] = await db.query("INSERT INTO combo_sounds (name, file_name, content_type) VALUES (?, ?, ?)", [name, fileName, contentType]);
        res.status(201).json({ success: true, data: { id: result.insertId, name, file_name: fileName, content_type: contentType, url: "/uploads/combo-sounds/" + encodeURIComponent(fileName) } });
    } catch (error) { await fs.unlink(filePath).catch(() => {}); console.error("上传连击音效失败：", error); res.status(500).json({ success: false, message: "上传音效失败，请确认数据库迁移已执行" }); }
});
app.put("/api/admin/combo-sounds/:id", requireAdmin, async (req, res) => {
    const id = Number(req.params.id); const name = String(req.body.name || "").trim();
    if (!Number.isInteger(id) || id < 1 || !name || name.length > 80) return res.status(400).json({ success: false, message: "音效编号或名称无效（名称最多 80 字）" });
    try { const [result] = await db.query("UPDATE combo_sounds SET name = ? WHERE id = ?", [name, id]); if (!result.affectedRows) return res.status(404).json({ success: false, message: "音效不存在" }); res.json({ success: true, message: "音效名称已更新" }); }
    catch (error) { console.error("编辑连击音效名称失败：", error); res.status(500).json({ success: false, message: "编辑音效名称失败" }); }
});

app.delete("/api/admin/combo-sounds/:id", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ success: false, message: "音效编号无效" });
    try {
        const [rows] = await db.query("SELECT file_name FROM combo_sounds WHERE id = ? LIMIT 1", [id]);
        if (!rows.length) return res.status(404).json({ success: false, message: "音效不存在" });
        await db.query("DELETE FROM combo_sounds WHERE id = ?", [id]);
        await fs.unlink(path.join(__dirname, "public", "uploads", "combo-sounds", path.basename(rows[0].file_name))).catch(() => {});
        res.json({ success: true, message: "音效已删除" });
    } catch (error) { console.error("删除连击音效失败：", error); res.status(500).json({ success: false, message: "删除音效失败" }); }
});

app.get("/api/subjects", requireLogin, async (req, res) => {
    try {
        const [subjects] = await db.query("SELECT id, name, description FROM subjects ORDER BY name ASC, id ASC");
        res.json({ success: true, data: subjects });
    } catch (error) {
        console.error("获取科目失败：", error);
        res.status(500).json({ success: false, message: "获取科目失败，请确认数据库迁移已执行" });
    }
});

// 用户：获取某科目的内容目录
app.get("/api/topics", requireLogin, async (req, res) => {
    try {
        const subjectId = Number(req.query.subject_id);
        if (!Number.isInteger(subjectId) || subjectId < 1) return res.status(400).json({ success: false, message: "科目无效" });
        const [rows] = await db.query(
            `SELECT t.id, t.subject_id, t.name, t.description, COUNT(q.id) AS question_count
             FROM topics t LEFT JOIN questions q ON q.topic_id = t.id AND q.is_active = 1
             WHERE t.subject_id = ? GROUP BY t.id ORDER BY t.sort_order, t.name, t.id`,
            [subjectId]
        );
        res.json({ success: true, data: rows });
    } catch (error) {
        console.error("获取内容目录失败：", error);
        res.status(500).json({ success: false, message: "获取内容目录失败，请确认已执行 migrations/004_topics.sql" });
    }
});

app.get("/api/questions", async (req, res) => {
    try {

        if (!req.session.user) {
            return res.status(401).json({
                success: false,
                message: "请先登录"
            });
        }

        const subjectId = req.query.subject_id ? Number(req.query.subject_id) : null;
        if (subjectId !== null && (!Number.isInteger(subjectId) || subjectId < 1)) return res.status(400).json({ success: false, message: "科目无效" });
        const topicId = req.query.topic_id ? Number(req.query.topic_id) : null;
        if (topicId !== null && (!Number.isInteger(topicId) || topicId < 1 || subjectId === null)) return res.status(400).json({ success: false, message: "内容目录无效" });
        if (topicId !== null) {
            const [topicRows] = await db.query("SELECT id FROM topics WHERE id = ? AND subject_id = ? LIMIT 1", [topicId, subjectId]);
            if (!topicRows.length) return res.status(404).json({ success: false, message: "该科目下没有此内容目录" });
        }
        let mode = "random";
        let questionCount = 10;
        const orderMode = req.query.order === "random" ? "random" : "sequential";
        if (subjectId !== null) {
            const [settings] = await db.query(
                "SELECT selection_mode, question_count FROM subject_quiz_settings WHERE subject_id = ? LIMIT 1",
                [subjectId]
            );
            if (settings.length) {
                mode = settings[0].selection_mode;
                questionCount = Number(settings[0].question_count) || 10;
            }
        }

        let questions;
        const filters = [];
        const filterParams = [];
        filters.push("is_active = 1");
        if (subjectId !== null) { filters.push("subject_id = ?"); filterParams.push(subjectId); }
        if (topicId !== null) { filters.push("topic_id = ?"); filterParams.push(topicId); }
        const subjectFilter = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
        if (mode === "all") {
            [questions] = await db.query(
                `SELECT id, question, option_a, option_b, option_c, option_d
                 FROM questions ${subjectFilter} ORDER BY ${orderMode === "random" ? "RAND()" : "id ASC"}`,
                filterParams
            );
        } else if (mode === "selected" && subjectId !== null) {
            const selectedFilters = ["selected.subject_id = ?", "q.is_active = 1"];
            const selectedParams = [subjectId];
            if (topicId !== null) { selectedFilters.push("q.topic_id = ?"); selectedParams.push(topicId); }
            [questions] = await db.query(
                `SELECT q.id, q.question, q.option_a, q.option_b, q.option_c, q.option_d
                 FROM subject_quiz_questions selected
                 JOIN questions q ON q.id = selected.question_id AND q.subject_id = selected.subject_id
                 WHERE ${selectedFilters.join(" AND ")} ORDER BY ${orderMode === "random" ? "RAND()" : "q.id ASC"}`,
                selectedParams
            );
        } else {
            const limit = Math.min(Math.max(questionCount, 1), 1000);
            if (orderMode === "random") {
                [questions] = await db.query(
                    `SELECT id, question, option_a, option_b, option_c, option_d
                     FROM questions ${subjectFilter} ORDER BY RAND() LIMIT ${limit}`,
                    filterParams
                );
            } else {
                [questions] = await db.query(
                    `SELECT id, question, option_a, option_b, option_c, option_d FROM (
                         SELECT id, question, option_a, option_b, option_c, option_d
                         FROM questions ${subjectFilter} ORDER BY RAND() LIMIT ${limit}
                     ) AS sampled_questions ORDER BY id ASC`,
                    filterParams
                );
            }
        }

        res.json({
            success: true,
            data: questions
        });

    } catch (error) {

        console.error("获取题目失败：", error);

        res.status(500).json({
            success: false,
            message: "获取题目失败"
        });
    }
});

// 单题校验在服务器端完成，不向题目列表暴露正确答案
app.post("/api/questions/:questionId/check", async (req, res) => {
    if (!req.session.user) return res.status(401).json({ success: false, message: "请先登录" });
    try {
        const questionId = Number(req.params.questionId);
        const answer = String(req.body.answer || "").toUpperCase();
        if (!Number.isInteger(questionId) || questionId < 1 || !["A", "B", "C", "D"].includes(answer)) {
            return res.status(400).json({ success: false, message: "题目编号或答案无效" });
        }
        const [rows] = await db.query("SELECT answer, option_c, option_d FROM questions WHERE id = ? LIMIT 1", [questionId]);
        if (!rows.length) return res.status(404).json({ success: false, message: "题目不存在" });
        if ((answer === "C" && !String(rows[0].option_c || "").trim()) || (answer === "D" && !String(rows[0].option_d || "").trim())) return res.status(400).json({ success: false, message: "该题没有此选项" });
        const isCorrect = answer === String(rows[0].answer).toUpperCase();
        if (!isCorrect) {
            await db.query(
                `INSERT INTO user_wrong_answers (user_id, question_id, user_answer) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE user_answer = VALUES(user_answer), created_at = CURRENT_TIMESTAMP`,
                [req.session.user.id, questionId, answer]
            );
            await db.query(
                `INSERT INTO user_question_progress (user_id, question_id, mastered) VALUES (?, ?, 0)
                 ON DUPLICATE KEY UPDATE mastered = 0, updated_at = CURRENT_TIMESTAMP`,
                [req.session.user.id, questionId]
            );
        }
        res.json({ success: true, is_correct: isCorrect });
    } catch (error) {
        console.error("检查答案失败：", error);
        res.status(500).json({ success: false, message: "检查答案失败" });
    }
});

// ====================
// 提交试卷并自动判分
// ====================
app.post("/api/submit-exam", requireLogin, async (req, res) => {
    const connection = await db.getConnection();

    try {
        const { answers } = req.body;

        // 检查参数
        if (!Array.isArray(answers)) {
            return res.status(400).json({
                success: false,
                message: "提交的数据格式不正确"
            });
        }

        if (answers.length === 0) {
            return res.status(400).json({
                success: false,
                message: "没有提交任何答案"
            });
        }

        // 开启事务
        await connection.beginTransaction();

        // 获取本次提交涉及的所有题目
        const questionIds = answers.map(item => item.question_id);

        const placeholders = questionIds.map(() => "?").join(",");

        const [questions] = await connection.query(
            `
            SELECT
                id,
                answer
            FROM questions
            WHERE id IN (${placeholders})
            `,
            questionIds
        );

        // 创建正确答案映射
        const answerMap = {};

        questions.forEach(question => {
            answerMap[question.id] = question.answer;
        });

        // 开始判分
        let correctCount = 0;

        const resultDetails = [];

        answers.forEach(item => {
            const questionId = Number(item.question_id);

            // 用户答案统一转成大写
            const rawAnswer = item.answer ?? item.user_answer;
            const userAnswer = rawAnswer
                ? String(rawAnswer).toUpperCase()
                : null;

            const correctAnswer = answerMap[questionId];

            const isCorrect =
                userAnswer !== null &&
                correctAnswer &&
                userAnswer === String(correctAnswer).toUpperCase();

            if (isCorrect) {
                correctCount++;
            }

            resultDetails.push({
                question_id: questionId,
                user_answer: userAnswer,
                correct_answer: correctAnswer,
                is_correct: isCorrect
            });
        });

        // 总题数
        const totalQuestions = answers.length;

        // 每题 100 / 总题数
        const score = Math.round(
            (correctCount / totalQuestions) * 100
        );

        // 保存考试记录
        const [examResult] = await connection.query(
            `
            INSERT INTO exam_records
            (
                user_id,
                total_questions,
                correct_questions,
                score
            )
            VALUES (?, ?, ?, ?)
            `,
            [
                req.session.user.id,
                totalQuestions,
                correctCount,
                score
            ]
        );

        const examId = examResult.insertId;

        // 保存每一道题的答题记录
        for (const item of resultDetails) {
            await connection.query(
                `
                INSERT INTO answer_records
                (
                    exam_id,
                    question_id,
                    user_answer,
                    correct_answer,
                    is_correct
                )
                VALUES (?, ?, ?, ?, ?)
                `,
                [
                    examId,
                    item.question_id,
                    item.user_answer,
                    item.correct_answer,
                    item.is_correct
                ]
            );
            if (!item.is_correct) {
                await connection.query(
                    `INSERT INTO user_question_progress (user_id, question_id, mastered)
                     VALUES (?, ?, 0)
                     ON DUPLICATE KEY UPDATE mastered = 0, updated_at = CURRENT_TIMESTAMP`,
                    [req.session.user.id, item.question_id]
                );
            }
        }

        // 提交事务
        await connection.commit();

        // 返回成绩
        res.json({
            success: true,
            message: "试卷提交成功",
            data: {
                exam_id: examId,
                total_questions: totalQuestions,
                correct_questions: correctCount,
                wrong_questions: totalQuestions - correctCount,
                score: score,
                details: resultDetails
            }
        });

    } catch (error) {

        // 出错回滚
        await connection.rollback();

        console.error("提交试卷失败：", error);

        res.status(500).json({
            success: false,
            message: "提交试卷失败"
        });

    } finally {
        connection.release();
    }
});

// 查询本次考试详情，仅允许记录所属用户访问
app.get("/api/exams/:examId", requireLogin, async (req, res) => {
    try {
        const examId = Number(req.params.examId);
        if (!Number.isInteger(examId) || examId < 1) {
            return res.status(400).json({ success: false, message: "考试记录编号无效" });
        }
        const [exams] = await db.query(
            `SELECT id AS exam_id, total_questions, correct_questions, score, created_at
             FROM exam_records WHERE id = ? AND user_id = ? LIMIT 1`,
            [examId, req.session.user.id]
        );
        if (!exams.length) {
            return res.status(404).json({ success: false, message: "未找到考试记录" });
        }
        const [details] = await db.query(
            `SELECT ar.question_id, q.question, q.option_a, q.option_b,
                    q.option_c, q.option_d, q.explanation,
                    ar.user_answer, ar.correct_answer, ar.is_correct
             FROM answer_records ar
             JOIN questions q ON q.id = ar.question_id
             WHERE ar.exam_id = ? ORDER BY ar.id ASC`,
            [examId]
        );
        res.json({ success: true, data: { ...exams[0], wrong_questions: exams[0].total_questions - exams[0].correct_questions, details } });
    } catch (error) {
        console.error("查询考试详情失败：", error);
        res.status(500).json({ success: false, message: "查询考试详情失败" });
    }
});

// 当前用户的考试成绩列表
app.get("/api/exams", requireLogin, async (req, res) => {
    try {
        const [exams] = await db.query(
            `SELECT id AS exam_id, total_questions, correct_questions, score, created_at
             FROM exam_records WHERE user_id = ? ORDER BY created_at DESC, id DESC`,
            [req.session.user.id]
        );
        res.json({ success: true, data: exams });
    } catch (error) {
        console.error("查询成绩列表失败：", error);
        res.status(500).json({ success: false, message: "查询成绩列表失败" });
    }
});

// 全站排行榜：按用户历史考试 score 累加排序，并返回当前用户名次。
app.get("/api/leaderboard", requireLogin, async (req, res) => {
    try {
        const [rows] = await db.query(
            `SELECT u.id AS user_id, u.username, u.avatar_url, SUM(e.score) AS total_score, COUNT(e.id) AS exam_count
             FROM users u
             JOIN exam_records e ON e.user_id = u.id
             GROUP BY u.id, u.username
             ORDER BY total_score DESC, exam_count DESC, u.username ASC`
        );
        const ranked = rows.map((row, index) => ({ ...row, rank: index + 1 }));
        const own = ranked.find(row => Number(row.user_id) === Number(req.session.user.id)) || null;
        res.json({ success: true, data: { entries: ranked.slice(0, 100), current_user: own, total_users: ranked.length } });
    } catch (error) {
        console.error("查询排行榜失败：", error);
        res.status(500).json({ success: false, message: "查询排行榜失败" });
    }
});

// 当前用户所有考试中的错题汇总
app.get("/api/wrong-answers", requireLogin, async (req, res) => {
    try {
        const [wrongAnswers] = await db.query(
            `SELECT wrong_rows.exam_id, wrong_rows.exam_date, wrong_rows.question_id,
                    wrong_rows.question, wrong_rows.option_a, wrong_rows.option_b,
                    wrong_rows.option_c, wrong_rows.option_d, wrong_rows.explanation,
                    wrong_rows.user_answer, wrong_rows.correct_answer
             FROM (
                 SELECT ar.exam_id, er.created_at AS exam_date, ar.question_id, q.question,
                        q.option_a, q.option_b, q.option_c, q.option_d, q.explanation,
                        ar.user_answer, ar.correct_answer, ar.id AS record_id
                 FROM answer_records ar
                 JOIN exam_records er ON er.id = ar.exam_id
                 JOIN questions q ON q.id = ar.question_id
                 WHERE er.user_id = ? AND ar.is_correct = 0
                 UNION ALL
                 SELECT NULL AS exam_id, wa.created_at AS exam_date, wa.question_id, q.question,
                        q.option_a, q.option_b, q.option_c, q.option_d, q.explanation,
                        wa.user_answer, q.answer AS correct_answer, wa.id AS record_id
                 FROM user_wrong_answers wa
                 JOIN questions q ON q.id = wa.question_id
                 WHERE wa.user_id = ?
                   AND NOT EXISTS (
                       SELECT 1 FROM answer_records ar
                       JOIN exam_records er ON er.id = ar.exam_id
                       WHERE er.user_id = wa.user_id AND ar.question_id = wa.question_id AND ar.is_correct = 0
                   )
             ) AS wrong_rows
             WHERE NOT EXISTS (
                 SELECT 1 FROM user_question_progress p
                 WHERE p.user_id = ? AND p.question_id = wrong_rows.question_id AND p.mastered = 1
             )
             ORDER BY wrong_rows.exam_date DESC, wrong_rows.exam_id DESC, wrong_rows.record_id ASC`,
            [req.session.user.id, req.session.user.id, req.session.user.id]
        );
        res.json({ success: true, data: wrongAnswers });
    } catch (error) {
        console.error("查询错题本失败：", error);
        res.status(500).json({ success: false, message: "查询错题本失败" });
    }
});

// 错题练习也由服务端判题，并保存掌握状态；考试历史记录保持不变。
app.post("/api/wrong-answers/:questionId/practice", requireLogin, async (req, res) => {
    try {
        const questionId = Number(req.params.questionId);
        const answer = String(req.body.answer || "").toUpperCase();
        if (!Number.isInteger(questionId) || questionId < 1 || !["A", "B", "C", "D"].includes(answer)) {
            return res.status(400).json({ success: false, message: "题目编号或答案无效" });
        }
        const [rows] = await db.query(
            `SELECT q.answer, q.option_c, q.option_d FROM questions q
             WHERE q.id = ? AND EXISTS (
                 SELECT 1 FROM answer_records ar
                 JOIN exam_records er ON er.id = ar.exam_id
                 WHERE ar.question_id = q.id AND ar.is_correct = 0 AND er.user_id = ?
                 UNION ALL
                 SELECT 1 FROM user_wrong_answers wa
                 WHERE wa.question_id = q.id AND wa.user_id = ?
             ) LIMIT 1`,
            [questionId, req.session.user.id, req.session.user.id]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "题目不存在" });
        if ((answer === "C" && !String(rows[0].option_c || "").trim()) || (answer === "D" && !String(rows[0].option_d || "").trim())) return res.status(400).json({ success: false, message: "该题没有此选项" });
        const isCorrect = answer === String(rows[0].answer).toUpperCase();
        await db.query(
            `INSERT INTO user_question_progress (user_id, question_id, mastered)
             VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE mastered = VALUES(mastered), updated_at = CURRENT_TIMESTAMP`,
            [req.session.user.id, questionId, isCorrect ? 1 : 0]
        );
        res.json({ success: true, is_correct: isCorrect });
    } catch (error) {
        console.error("提交错题练习失败：", error);
        res.status(500).json({ success: false, message: "练习结果保存失败，请确认数据库迁移已执行" });
    }
});

// 管理员：科目和题库管理
app.get("/api/admin/scores/classes", requireAdmin, async (_req, res) => {
    try {
        const [counts] = await db.query("SELECT class_name, COUNT(*) AS user_count FROM users WHERE role = 'user' AND class_name IS NOT NULL GROUP BY class_name");
        const countMap = new Map(counts.map(row => [row.class_name, Number(row.user_count)]));
        res.json({ success: true, data: ALLOWED_CLASSES.map(name => ({ class_name: name, user_count: countMap.get(name) || 0 })) });
    } catch (error) { console.error("读取班级成绩失败：", error); res.status(500).json({ success: false, message: "读取班级成绩失败，请确认已执行班级字段迁移" }); }
});

app.get("/api/admin/scores/users", requireAdmin, async (req, res) => {
    const className = String(req.query.class_name || "");
    if (!ALLOWED_CLASSES.includes(className)) return res.status(400).json({ success: false, message: "班级无效" });
    try {
        const [rows] = await db.query(
            `SELECT u.id AS user_id, u.username, u.created_at,
                    COUNT(DISTINCT e.id) AS exam_count,
                    COALESCE(SUM(e.total_questions), 0) AS total_questions,
                    COALESCE(SUM(e.correct_questions), 0) AS correct_questions,
                    COALESCE(SUM(e.total_questions - e.correct_questions), 0) AS wrong_questions,
                    CASE WHEN COALESCE(SUM(e.total_questions), 0) = 0 THEN 0
                         ELSE ROUND(SUM(e.correct_questions) * 100 / SUM(e.total_questions), 1) END AS accuracy,
                    CASE WHEN COALESCE(SUM(e.total_questions), 0) = 0 THEN 0
                         ELSE ROUND(SUM(e.total_questions - e.correct_questions) * 100 / SUM(e.total_questions), 1) END AS error_rate
             FROM users u LEFT JOIN exam_records e ON e.user_id = u.id
             WHERE u.role = 'user' AND u.class_name = ?
             GROUP BY u.id, u.username, u.created_at ORDER BY u.username, u.id`, [className]);
        const [progressRows] = await db.query(
            `SELECT u.id AS user_id, s.id AS subject_id, s.name AS subject_name,
                    t.id AS topic_id, t.name AS topic_name,
                    COUNT(DISTINCT q.id) AS total_questions,
                    COUNT(DISTINCT CASE WHEN progress.question_id IS NOT NULL
                        AND (COALESCE(qs.selection_mode, 'random') <> 'selected' OR sq.question_id IS NOT NULL)
                        THEN q.id END) AS answered_questions,
                    COUNT(DISTINCT CASE WHEN progress.was_correct = 1
                        AND (COALESCE(qs.selection_mode, 'random') <> 'selected' OR sq.question_id IS NOT NULL)
                        THEN q.id END) AS correct_questions,
                    COUNT(DISTINCT CASE WHEN COALESCE(qs.selection_mode, 'random') = 'selected'
                        THEN sq.question_id ELSE q.id END) AS eligible_questions,
                    COALESCE(qs.selection_mode, 'random') AS selection_mode,
                    COALESCE(qs.question_count, 10) AS configured_question_count
             FROM users u
             CROSS JOIN subjects s
             LEFT JOIN topics t ON t.subject_id = s.id
             LEFT JOIN questions q ON q.subject_id = s.id AND q.topic_id <=> t.id AND q.is_active = 1
             LEFT JOIN subject_quiz_settings qs ON qs.subject_id = s.id
             LEFT JOIN subject_quiz_questions sq ON sq.subject_id = s.id AND sq.question_id = q.id
             LEFT JOIN (
                 SELECT er.user_id, ar.question_id, MAX(ar.is_correct) AS was_correct
                 FROM exam_records er JOIN answer_records ar ON ar.exam_id = er.id
                 GROUP BY er.user_id, ar.question_id
             ) progress ON progress.user_id = u.id AND progress.question_id = q.id
             WHERE u.role = 'user' AND u.class_name = ?
             GROUP BY u.id, s.id, s.name, t.id, t.name, t.sort_order,
                      qs.selection_mode, qs.question_count
             ORDER BY s.name, t.sort_order, t.name`, [className]);
        const usersById = new Map(rows.map(user => [Number(user.user_id), { ...user, subjects: [] }]));
        for (const item of progressRows) {
            const user = usersById.get(Number(item.user_id));
            if (!user) continue;
            let subject = user.subjects.find(entry => Number(entry.subject_id) === Number(item.subject_id));
            if (!subject) {
                subject = { subject_id: item.subject_id, subject_name: item.subject_name, topics: [] };
                user.subjects.push(subject);
            }
            if (Number(item.eligible_questions) > 0) {
                const available = Number(item.eligible_questions), answered = Number(item.answered_questions);
                const correct = Number(item.correct_questions);
                const mode = item.selection_mode || "random";
                const configured = Number(item.configured_question_count) || 10;
                const target = mode === "random" ? Math.min(configured, available) : available;
                const ruleLabel = mode === "random" ? `随机需答对 ${target} 题` : mode === "selected" ? `手动题单需答对 ${target} 题` : `全部 ${target} 题均需答对`;
                subject.topics.push({
                    topic_id: item.topic_id,
                    topic_name: item.topic_name || "未分类专项",
                    available_questions: available,
                    answered_questions: answered,
                    correct_questions: correct,
                    target_questions: target,
                    rule_label: ruleLabel,
                    completed: target > 0 && correct >= target
                });
            }
        }
        res.json({ success: true, data: [...usersById.values()] });
    } catch (error) { console.error("读取用户成绩失败：", error); res.status(500).json({ success: false, message: "读取用户成绩失败" }); }
});

app.get("/api/admin/scores/users/:userId", requireAdmin, async (req, res) => {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId < 1) return res.status(400).json({ success: false, message: "用户编号无效" });
    try {
        const [users] = await db.query("SELECT id AS user_id, username, class_name FROM users WHERE id = ? AND role = 'user' LIMIT 1", [userId]);
        if (!users.length) return res.status(404).json({ success: false, message: "用户不存在" });
        const [history] = await db.query(
            `SELECT er.id AS exam_id, er.created_at, er.total_questions, er.correct_questions, er.score,
                    ar.question_id, q.question, ar.user_answer, ar.correct_answer, ar.is_correct
             FROM exam_records er JOIN answer_records ar ON ar.exam_id = er.id
             JOIN questions q ON q.id = ar.question_id
             WHERE er.user_id = ? ORDER BY er.created_at DESC, er.id DESC, ar.id ASC`, [userId]);
        res.json({ success: true, data: { user: users[0], history } });
    } catch (error) { console.error("读取用户答题历史失败：", error); res.status(500).json({ success: false, message: "读取用户答题历史失败" }); }
});

app.post("/api/admin/scores/export", requireAdmin, async (req, res) => {
    const requested = req.body.class_names;
    const allowedFields = {
        class_name: "班级", username: "用户名", exam_id: "考试编号", created_at: "考试时间",
        total_questions: "题目数", correct_questions: "正确数", wrong_questions: "错误数",
        accuracy: "正确率", score: "得分", question_id: "题目编号", question: "题目",
        user_answer: "用户答案", correct_answer: "正确答案", is_correct: "是否正确",
        completed_topics: "已完成专项", in_progress_topics: "进行中专项"
    };
    const requestedFields = req.body.fields;
    if (!Array.isArray(requested) || !requested.length || requested.some(name => !ALLOWED_CLASSES.includes(name))) {
        return res.status(400).json({ success: false, message: "请选择至少一个有效班级" });
    }
    if (!Array.isArray(requestedFields) || !requestedFields.length || requestedFields.some(field => !Object.prototype.hasOwnProperty.call(allowedFields, field))) {
        return res.status(400).json({ success: false, message: "请选择至少一个有效导出字段" });
    }
    const classNames = [...new Set(requested)];
    try {
        const [rows] = await db.query(
            `SELECT u.id AS user_id, u.class_name, u.username, er.id AS exam_id, er.created_at,
                    er.total_questions, er.correct_questions, er.score, q.id AS question_id,
                    q.question, ar.user_answer, ar.correct_answer, ar.is_correct
             FROM users u JOIN exam_records er ON er.user_id = u.id
             JOIN answer_records ar ON ar.exam_id = er.id JOIN questions q ON q.id = ar.question_id
             WHERE u.role = 'user' AND u.class_name IN (${classNames.map(() => "?").join(",")})
             ORDER BY u.class_name, u.username, er.created_at, er.id, ar.id`, classNames);
        const topicProgressByUser = new Map();
        if (requestedFields.includes("completed_topics") || requestedFields.includes("in_progress_topics")) {
            const [topicRows] = await db.query(
                `SELECT u.id AS user_id, s.name AS subject_name, t.name AS topic_name,
                        COUNT(DISTINCT CASE WHEN progress.question_id IS NOT NULL
                            AND (COALESCE(qs.selection_mode, 'random') <> 'selected' OR sq.question_id IS NOT NULL)
                            THEN q.id END) AS answered_questions,
                        COUNT(DISTINCT CASE WHEN progress.was_correct = 1
                            AND (COALESCE(qs.selection_mode, 'random') <> 'selected' OR sq.question_id IS NOT NULL)
                            THEN q.id END) AS correct_questions,
                        COUNT(DISTINCT CASE WHEN COALESCE(qs.selection_mode, 'random') = 'selected'
                            THEN sq.question_id ELSE q.id END) AS eligible_questions,
                        COALESCE(qs.selection_mode, 'random') AS selection_mode,
                        COALESCE(qs.question_count, 10) AS configured_question_count
                 FROM users u CROSS JOIN subjects s
                 LEFT JOIN topics t ON t.subject_id = s.id
                 LEFT JOIN questions q ON q.subject_id = s.id AND q.topic_id <=> t.id AND q.is_active = 1
                 LEFT JOIN subject_quiz_settings qs ON qs.subject_id = s.id
                 LEFT JOIN subject_quiz_questions sq ON sq.subject_id = s.id AND sq.question_id = q.id
                 LEFT JOIN (
                     SELECT er.user_id, ar.question_id, MAX(ar.is_correct) AS was_correct
                     FROM exam_records er JOIN answer_records ar ON ar.exam_id = er.id
                     GROUP BY er.user_id, ar.question_id
                 ) progress ON progress.user_id = u.id AND progress.question_id = q.id
                 WHERE u.role = 'user' AND u.class_name IN (${classNames.map(() => "?").join(",")})
                 GROUP BY u.id, s.id, s.name, t.id, t.name, t.sort_order, qs.selection_mode, qs.question_count
                 ORDER BY u.id, s.name, t.sort_order, t.name`, classNames);
            for (const item of topicRows) {
                const available = Number(item.eligible_questions);
                if (!available) continue;
                const mode = item.selection_mode || "random";
                const configured = Number(item.configured_question_count) || 10;
                const target = mode === "random" ? Math.min(configured, available) : available;
                const correct = Number(item.correct_questions);
                const completed = target > 0 && correct >= target;
                const label = `${item.subject_name} / ${item.topic_name || "未分类专项"}（${correct}/${target}题正确）`;
                if (!topicProgressByUser.has(Number(item.user_id))) topicProgressByUser.set(Number(item.user_id), { completed: [], inProgress: [] });
                const userTopics = topicProgressByUser.get(Number(item.user_id));
                if (completed) userTopics.completed.push(label);
                else if (Number(item.answered_questions) > 0) userTopics.inProgress.push(label);
            }
        }
        const safe = value => {
            let text = value == null ? "" : String(value);
            if (/^[\s]*[=+@\-]/.test(text)) text = "'" + text;
            return `"${text.replace(/"/g, '""')}"`;
        };
        const values = {
            class_name: row => row.class_name,
            username: row => row.username,
            exam_id: row => row.exam_id,
            created_at: row => row.created_at,
            total_questions: row => row.total_questions,
            correct_questions: row => row.correct_questions,
            wrong_questions: row => Number(row.total_questions) - Number(row.correct_questions),
            accuracy: row => `${Number(row.total_questions) ? Math.round(Number(row.correct_questions) * 1000 / Number(row.total_questions)) / 10 : 0}%`,
            score: row => row.score,
            question_id: row => row.question_id,
            question: row => row.question,
            user_answer: row => row.user_answer,
            correct_answer: row => row.correct_answer,
            is_correct: row => Number(row.is_correct) ? "正确" : "错误",
            completed_topics: row => (topicProgressByUser.get(Number(row.user_id))?.completed || []).join("；") || "无",
            in_progress_topics: row => (topicProgressByUser.get(Number(row.user_id))?.inProgress || []).join("；") || "无"
        };
        const fields = requestedFields;
        const classFields = new Set(["class_name"]);
        const userFields = new Set(["username", "completed_topics", "in_progress_topics"]);
        const examFields = new Set(["exam_id", "created_at", "total_questions", "correct_questions", "wrong_questions", "accuracy", "score"]);
        let previous = null;
        const lines = [[...fields.map(field => allowedFields[field])], ...rows.map(row => {
            const sameClass = previous && String(row.class_name) === String(previous.class_name);
            const sameUser = sameClass && String(row.user_id) === String(previous.user_id);
            const sameExam = sameUser && String(row.exam_id) === String(previous.exam_id);
            const line = fields.map(field => {
                if ((classFields.has(field) && sameClass) || (userFields.has(field) && sameUser) || (examFields.has(field) && sameExam)) return "";
                return values[field](row);
            });
            previous = row;
            return line;
        })];
        const csv = "\uFEFF" + lines.map(line => line.map(safe).join(",")).join("\r\n");
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", "attachment; filename*=UTF-8''" + encodeURIComponent("答题成绩明细.csv"));
        res.send(csv);
    } catch (error) { console.error("导出成绩失败：", error); res.status(500).json({ success: false, message: "导出成绩失败" }); }
});

app.get("/api/admin/subjects", requireAdmin, async (req, res) => {
    try {
        const [rows] = await db.query("SELECT s.id, s.name, s.description, COUNT(q.id) AS question_count FROM subjects s LEFT JOIN questions q ON q.subject_id = s.id AND q.is_active = 1 GROUP BY s.id ORDER BY s.name, s.id");
        res.json({ success: true, data: rows });
    } catch (error) { console.error("管理员查询科目失败：", error); res.status(500).json({ success: false, message: "查询科目失败" }); }
});

// 管理员：内容目录管理
app.get("/api/admin/topics", requireAdmin, async (req, res) => {
    try {
        const subjectId = Number(req.query.subject_id);
        if (!Number.isInteger(subjectId) || subjectId < 1) return res.status(400).json({ success: false, message: "请指定有效科目" });
        const [rows] = await db.query(
            `SELECT t.id, t.subject_id, t.name, t.description, t.sort_order, COUNT(q.id) AS question_count
             FROM topics t LEFT JOIN questions q ON q.topic_id = t.id AND q.is_active = 1
             WHERE t.subject_id = ? GROUP BY t.id ORDER BY t.sort_order, t.name, t.id`,
            [subjectId]
        );
        res.json({ success: true, data: rows });
    } catch (error) { console.error("管理员查询内容目录失败：", error); res.status(500).json({ success: false, message: "查询内容目录失败，请确认已执行 migrations/004_topics.sql" }); }
});
app.post("/api/admin/topics", requireAdmin, async (req, res) => {
    try {
        const subjectId = Number(req.body.subject_id), name = String(req.body.name || "").trim(), description = String(req.body.description || "").trim(), sortOrder = Number(req.body.sort_order || 0);
        if (!Number.isInteger(subjectId) || subjectId < 1 || !name || name.length > 100 || !Number.isInteger(sortOrder)) return res.status(400).json({ success: false, message: "请填写有效科目、目录名称和排序值" });
        const [result] = await db.query("INSERT INTO topics (subject_id, name, description, sort_order) VALUES (?, ?, ?, ?)", [subjectId, name, description, sortOrder]);
        res.status(201).json({ success: true, data: { id: result.insertId, subject_id: subjectId, name, description } });
    } catch (error) { res.status(error.code === "ER_DUP_ENTRY" ? 409 : 500).json({ success: false, message: error.code === "ER_DUP_ENTRY" ? "该科目下已存在同名目录" : "新增目录失败" }); }
});
app.put("/api/admin/topics/:id", requireAdmin, async (req, res) => {
    try {
        const id = Number(req.params.id), subjectId = Number(req.body.subject_id), name = String(req.body.name || "").trim(), description = String(req.body.description || "").trim();
        const sortOrder = Number(req.body.sort_order || 0);
        if (!Number.isInteger(id) || id < 1 || !Number.isInteger(subjectId) || subjectId < 1 || !name || name.length > 100 || !Number.isInteger(sortOrder)) return res.status(400).json({ success: false, message: "目录字段无效" });
        const [existing] = await db.query("SELECT subject_id FROM topics WHERE id = ? LIMIT 1", [id]);
        if (!existing.length) return res.status(404).json({ success: false, message: "目录不存在" });
        if (Number(existing[0].subject_id) !== subjectId) return res.status(400).json({ success: false, message: "目录不能直接移动到其他科目" });
        await db.query("UPDATE topics SET name = ?, description = ?, sort_order = ? WHERE id = ?", [name, description, sortOrder, id]);
        res.json({ success: true });
    } catch (error) { res.status(error.code === "ER_DUP_ENTRY" ? 409 : 500).json({ success: false, message: error.code === "ER_DUP_ENTRY" ? "该科目下已存在同名目录" : "更新目录失败" }); }
});
app.delete("/api/admin/topics/:id", requireAdmin, async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id < 1) return res.status(400).json({ success: false, message: "目录编号无效" });
        const [result] = await db.query("DELETE FROM topics WHERE id = ?", [id]);
        if (!result.affectedRows) return res.status(404).json({ success: false, message: "目录不存在" });
        res.json({ success: true, message: "目录已删除；原目录内题目保留为未分类" });
    } catch (error) { console.error("删除内容目录失败：", error); res.status(500).json({ success: false, message: "删除目录失败" }); }
});
app.post("/api/admin/subjects", requireAdmin, async (req, res) => {
    try {
        const name = String(req.body.name || "").trim();
        const description = String(req.body.description || "").trim();
        if (!name || name.length > 100) return res.status(400).json({ success: false, message: "科目名称不能为空且不超过100字" });
        const [result] = await db.query("INSERT INTO subjects (name, description) VALUES (?, ?)", [name, description]);
        res.status(201).json({ success: true, data: { id: result.insertId, name, description } });
    } catch (error) { res.status(error.code === "ER_DUP_ENTRY" ? 409 : 500).json({ success: false, message: error.code === "ER_DUP_ENTRY" ? "科目名称已存在" : "新增科目失败" }); }
});
app.put("/api/admin/subjects/:id", requireAdmin, async (req, res) => {
    try {
        const id = Number(req.params.id), name = String(req.body.name || "").trim(), description = String(req.body.description || "").trim();
        if (!Number.isInteger(id) || id < 1 || !name || name.length > 100) return res.status(400).json({ success: false, message: "科目编号或名称无效" });
        const [result] = await db.query("UPDATE subjects SET name = ?, description = ? WHERE id = ?", [name, description, id]);
        if (!result.affectedRows) return res.status(404).json({ success: false, message: "科目不存在" });
        res.json({ success: true });
    } catch (error) { res.status(error.code === "ER_DUP_ENTRY" ? 409 : 500).json({ success: false, message: error.code === "ER_DUP_ENTRY" ? "科目名称已存在" : "更新科目失败" }); }
});
app.delete("/api/admin/subjects/:id", requireAdmin, async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id < 1) return res.status(400).json({ success: false, message: "科目编号无效" });
        const [result] = await db.query("DELETE FROM subjects WHERE id = ?", [id]);
        if (!result.affectedRows) return res.status(404).json({ success: false, message: "科目不存在" });
        res.json({ success: true });
    } catch (error) { res.status(error.code === "ER_ROW_IS_REFERENCED_2" ? 409 : 500).json({ success: false, message: error.code === "ER_ROW_IS_REFERENCED_2" ? "该科目仍有题目，请先移走或删除题目" : "删除科目失败" }); }
});

app.get("/api/admin/questions", requireAdmin, async (req, res) => {
    try {
        const subjectId = req.query.subject_id ? Number(req.query.subject_id) : null;
        const topicId = req.query.topic_id ? Number(req.query.topic_id) : null;
        const status = String(req.query.status || "active");
        const search = String(req.query.search || "").trim().slice(0, 100);
        const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 100);
        const offset = Math.max(Number(req.query.offset) || 0, 0);
        if (subjectId !== null && (!Number.isInteger(subjectId) || subjectId < 1)) return res.status(400).json({ success: false, message: "科目无效" });
        if (topicId !== null && (!Number.isInteger(topicId) || topicId < 1 || subjectId === null)) return res.status(400).json({ success: false, message: "请先选择科目，再筛选目录" });
        if (!["active", "archived", "all"].includes(status)) return res.status(400).json({ success: false, message: "题目状态筛选无效" });
        const conditions = [];
        const params = [];
        if (subjectId !== null) { conditions.push("q.subject_id = ?"); params.push(subjectId); }
        if (topicId !== null) { conditions.push("q.topic_id = ?"); params.push(topicId); }
        if (status === "active") conditions.push("q.is_active = 1");
        if (status === "archived") conditions.push("q.is_active = 0");
        if (search) { conditions.push("(q.question LIKE ? OR q.option_a LIKE ? OR q.option_b LIKE ? OR q.option_c LIKE ? OR q.option_d LIKE ?)"); params.push(...Array(5).fill("%" + search + "%")); }
        const where = conditions.length ? "WHERE " + conditions.join(" AND ") : "";
        const [countRows] = await db.query("SELECT COUNT(*) AS total FROM questions q " + where, params);
        const [rows] = await db.query(
            "SELECT q.id, q.subject_id, q.topic_id, t.name AS topic_name, q.question, q.option_a, q.option_b, q.option_c, q.option_d, q.answer, q.explanation, q.is_active " +
            "FROM questions q LEFT JOIN topics t ON t.id = q.topic_id " + where + " ORDER BY q.id DESC LIMIT ? OFFSET ?",
            [...params, limit, offset]
        );
        res.json({ success: true, data: rows, total: Number(countRows[0].total), limit, offset });
    } catch (error) { console.error("管理员查询题目失败：", error); res.status(500).json({ success: false, message: "查询题目失败，请确认已执行 migrations/005_question_archive.sql" }); }
});
app.post("/api/admin/questions/bulk-update", requireAdmin, async (req, res) => {
    const rawIds = req.body.question_ids;
    if (!Array.isArray(rawIds) || rawIds.some(id => !Number.isInteger(Number(id)) || Number(id) < 1)) return res.status(400).json({ success: false, message: "批量题目列表无效" });
    const ids = [...new Set(rawIds.map(Number))];
    let subjectId = req.body.subject_id === "" || req.body.subject_id === null || req.body.subject_id === undefined ? null : Number(req.body.subject_id);
    const topicId = req.body.topic_id === "" || req.body.topic_id === null || req.body.topic_id === undefined ? null : Number(req.body.topic_id);
    if (!ids.length || ids.length > 500 || (subjectId !== null && (!Number.isInteger(subjectId) || subjectId < 1)) || (topicId !== null && (!Number.isInteger(topicId) || topicId < 1))) return res.status(400).json({ success: false, message: "请选择 1 至 500 道题及有效的目标科目/目录" });
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        if (topicId !== null) {
            const [topics] = await connection.query("SELECT subject_id FROM topics WHERE id = ? LIMIT 1", [topicId]);
            if (!topics.length) { await connection.rollback(); return res.status(400).json({ success: false, message: "目标目录不存在" }); }
            const topicSubjectId = Number(topics[0].subject_id);
            if (subjectId !== null && subjectId !== topicSubjectId) { await connection.rollback(); return res.status(400).json({ success: false, message: "目标目录不属于所选科目" }); }
            subjectId = topicSubjectId;
        }
        if (subjectId !== null) {
            const [subjects] = await connection.query("SELECT id FROM subjects WHERE id = ? LIMIT 1", [subjectId]);
            if (!subjects.length) { await connection.rollback(); return res.status(400).json({ success: false, message: "目标科目不存在" }); }
        }
        const placeholders = ids.map(() => "?").join(",");
        const [found] = await connection.query("SELECT id FROM questions WHERE id IN (" + placeholders + ") FOR UPDATE", ids);
        if (found.length !== ids.length) { await connection.rollback(); return res.status(404).json({ success: false, message: "所选题目中有题目不存在，请刷新后重试" }); }
        if (subjectId === null) {
            await connection.query("UPDATE questions SET topic_id = NULL WHERE id IN (" + placeholders + ")", ids);
        } else {
            await connection.query("UPDATE questions SET subject_id = ?, topic_id = ? WHERE id IN (" + placeholders + ")", [subjectId, topicId, ...ids]);
            await connection.query("DELETE FROM subject_quiz_questions WHERE question_id IN (" + placeholders + ") AND subject_id <> ?", [...ids, subjectId]);
        }
        await connection.commit();
        res.json({ success: true, affected: ids.length, message: "批量修改完成" });
    } catch (error) {
        if (connection) await connection.rollback().catch(() => {});
        console.error("批量修改题目失败：", error);
        res.status(500).json({ success: false, message: "批量修改失败" });
    } finally { if (connection) connection.release(); }
});
app.post("/api/admin/questions/bulk-archive", requireAdmin, async (req, res) => {
    try {
        const rawIds = req.body.question_ids;
        if (!Array.isArray(rawIds) || rawIds.some(id => !Number.isInteger(Number(id)) || Number(id) < 1)) return res.status(400).json({ success: false, message: "批量题目列表无效" });
        const ids = [...new Set(rawIds.map(Number))];
        if (!ids.length || ids.length > 500) return res.status(400).json({ success: false, message: "一次请选择 1 至 500 道题" });
        const placeholders = ids.map(() => "?").join(",");
        const [result] = await db.query("UPDATE questions SET is_active = 0 WHERE is_active = 1 AND id IN (" + placeholders + ")", ids);
        res.json({ success: true, affected: result.affectedRows, message: "选中题目已归档，历史记录保留" });
    } catch (error) { console.error("批量归档题目失败：", error); res.status(500).json({ success: false, message: "批量归档失败" }); }
});
app.post("/api/admin/questions/bulk-restore", requireAdmin, async (req, res) => {
    try {
        const rawIds = req.body.question_ids;
        if (!Array.isArray(rawIds) || rawIds.some(id => !Number.isInteger(Number(id)) || Number(id) < 1)) return res.status(400).json({ success: false, message: "批量题目列表无效" });
        const ids = [...new Set(rawIds.map(Number))];
        if (!ids.length || ids.length > 500) return res.status(400).json({ success: false, message: "一次请选择 1 至 500 道题" });
        const placeholders = ids.map(() => "?").join(",");
        const [result] = await db.query("UPDATE questions SET is_active = 1 WHERE is_active = 0 AND id IN (" + placeholders + ")", ids);
        res.json({ success: true, affected: result.affectedRows, message: "选中题目已恢复" });
    } catch (error) { console.error("批量恢复题目失败：", error); res.status(500).json({ success: false, message: "批量恢复失败" }); }
});
app.post("/api/admin/questions", requireAdmin, async (req, res) => {
    try {
        const q = validateQuestion(req.body);
        if (!q) return res.status(400).json({ success: false, message: "请填写题目、四个选项、正确答案和科目" });
        const [subject] = await db.query("SELECT id FROM subjects WHERE id = ?", [q.subject_id]);
        if (!subject.length) return res.status(400).json({ success: false, message: "所选科目不存在" });
        if (q.topic_id !== null) { const [topic] = await db.query("SELECT id FROM topics WHERE id = ? AND subject_id = ?", [q.topic_id, q.subject_id]); if (!topic.length) return res.status(400).json({ success: false, message: "所选目录不属于当前科目" }); }
        const [result] = await db.query("INSERT INTO questions (subject_id, topic_id, question, option_a, option_b, option_c, option_d, answer, explanation) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", [q.subject_id,q.topic_id,q.question,q.option_a,q.option_b,q.option_c,q.option_d,q.answer,q.explanation]);
        res.status(201).json({ success: true, id: result.insertId });
    } catch (error) { console.error("管理员新增题目失败：", error); res.status(500).json({ success: false, message: "新增题目失败" }); }
});
app.put("/api/admin/questions/:id", requireAdmin, async (req, res) => {
    try {
        const id = Number(req.params.id), q = validateQuestion(req.body);
        if (!Number.isInteger(id) || id < 1 || !q) return res.status(400).json({ success: false, message: "题目编号或字段无效" });
        const [subject] = await db.query("SELECT id FROM subjects WHERE id = ?", [q.subject_id]);
        if (!subject.length) return res.status(400).json({ success: false, message: "所选科目不存在" });
        if (q.topic_id !== null) { const [topic] = await db.query("SELECT id FROM topics WHERE id = ? AND subject_id = ?", [q.topic_id, q.subject_id]); if (!topic.length) return res.status(400).json({ success: false, message: "所选目录不属于当前科目" }); }
        const [result] = await db.query("UPDATE questions SET subject_id=?, topic_id=?, question=?, option_a=?, option_b=?, option_c=?, option_d=?, answer=?, explanation=? WHERE id=?", [q.subject_id,q.topic_id,q.question,q.option_a,q.option_b,q.option_c,q.option_d,q.answer,q.explanation,id]);
        if (!result.affectedRows) return res.status(404).json({ success: false, message: "题目不存在" });
        await db.query("DELETE FROM subject_quiz_questions WHERE question_id = ? AND subject_id <> ?", [id, q.subject_id]);
        res.json({ success: true });
    } catch (error) { console.error("管理员更新题目失败：", error); res.status(500).json({ success: false, message: "更新题目失败" }); }
});
app.delete("/api/admin/questions/:id", requireAdmin, async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id < 1) return res.status(400).json({ success: false, message: "题目编号无效" });
        const [result] = await db.query("UPDATE questions SET is_active = 0 WHERE id = ? AND is_active = 1", [id]);
        if (!result.affectedRows) {
            const [existing] = await db.query("SELECT id FROM questions WHERE id = ? LIMIT 1", [id]);
            if (!existing.length) return res.status(404).json({ success: false, message: "题目不存在" });
        }
        res.json({ success: true, message: "题目已归档，历史考试记录和原题内容均已保留" });
    } catch (error) { console.error("归档题目失败：", error); res.status(500).json({ success: false, message: "归档题目失败，请确认已执行 migrations/005_question_archive.sql" }); }
});
app.post("/api/admin/questions/:id/restore", requireAdmin, async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id < 1) return res.status(400).json({ success: false, message: "题目编号无效" });
        const [existing] = await db.query("SELECT id FROM questions WHERE id = ? LIMIT 1", [id]);
        if (!existing.length) return res.status(404).json({ success: false, message: "题目记录不存在" });
        await db.query("UPDATE questions SET is_active = 1 WHERE id = ?", [id]);
        res.json({ success: true, message: "题目已恢复到可用题库" });
    } catch (error) { console.error("恢复题目失败：", error); res.status(500).json({ success: false, message: "恢复题目失败" }); }
});

// ====================
// 启动服务器
// ====================
app.listen(PORT, "0.0.0.0", () => {
    console.log(
        `答题网站服务器已启动：http://0.0.0.0:${PORT}`
    );
});
