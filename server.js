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

// 基础安全响应头：避免 MIME 嗅探、被第三方页面嵌入以及来源路径泄露。
app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
});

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
// 登录安全辅助
// ====================
// 登录失败按用户名限流，避免暴力猜解密码；只记录失败次数，不影响正常登录。
const LOGIN_FAILURE_LIMIT = 15;
const LOGIN_FAILURE_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_BLOCK_MS = 5 * 60 * 1000;
const loginFailures = new Map();

function readLoginFailure(key) {
    const record = loginFailures.get(key);
    if (!record) return null;
    if (record.blockedUntil && record.blockedUntil > Date.now()) return record;
    if (Date.now() - record.firstFailureAt > LOGIN_FAILURE_WINDOW_MS) {
        loginFailures.delete(key);
        return null;
    }
    return record;
}

function recordLoginFailure(key) {
    const now = Date.now();
    const record = readLoginFailure(key) || { count: 0, firstFailureAt: now, blockedUntil: 0 };
    record.count += 1;
    if (record.count >= LOGIN_FAILURE_LIMIT) {
        record.blockedUntil = now + LOGIN_BLOCK_MS;
        record.count = 0;
        record.firstFailureAt = now;
    }
    loginFailures.set(key, record);
    if (loginFailures.size > 5000) {
        for (const [storedKey, storedRecord] of loginFailures) {
            if (!storedRecord.blockedUntil || storedRecord.blockedUntil <= now) loginFailures.delete(storedKey);
        }
    }
}

// 登录成功后重新生成会话编号，避免会话固定攻击。
function regenerateSession(req) {
    return new Promise((resolve, reject) => {
        req.session.regenerate(error => (error ? reject(error) : resolve()));
    });
}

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
app.get("/api/db-test", requireAdmin, async (req, res) => {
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
app.get("/api/users", requireAdmin, async (req, res) => {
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

        const loginKey = username.toLowerCase();
        const blocked = readLoginFailure(loginKey);
        if (blocked?.blockedUntil > Date.now()) {
            const minutes = Math.max(1, Math.ceil((blocked.blockedUntil - Date.now()) / 60000));
            return res.status(429).json({
                success: false,
                message: `密码错误次数过多，请在 ${minutes} 分钟后再试`
            });
        }

        const [rows] = await db.query(
            "SELECT id, username, password, role, avatar_url, class_name FROM users WHERE username = ? LIMIT 1",
            [username]
        );

        if (rows.length === 0) {
            recordLoginFailure(loginKey);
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
            recordLoginFailure(loginKey);
            return res.status(401).json({
                success: false,
                message: "用户名或密码错误"
            });
        }

        // Treat the class selected on this login as the persisted value. This also
        // repairs accounts created before the class field was introduced.
        await db.query("UPDATE users SET class_name = ? WHERE id = ?", [className, user.id]);

        loginFailures.delete(loginKey);
        await regenerateSession(req);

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
        await regenerateSession(req);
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

function normalizeFillAnswer(value) {
    let text = String(value ?? "").normalize("NFKC").toLowerCase();
    text = text.replace(/[−–—﹣－]/g, "-");
    text = text.replace(/[\s\u3000]+/g, "");
    text = text.replace(/[，、,;；]/g, "");
    text = text.replace(/[。.]+$/g, "");
    text = text.replace(/[“”"'‘’]/g, "");
    return text;
}
function parseAcceptedAnswers(value) {
    let items = [];
    if (Array.isArray(value)) items = value;
    else if (typeof value === "string" && value.trim()) {
        const trimmed = value.trim();
        if (trimmed.startsWith("[")) {
            try { const parsed = JSON.parse(trimmed); items = Array.isArray(parsed) ? parsed : []; } catch (_) { items = trimmed.split(/\r?\n/); }
        } else items = trimmed.split(/\r?\n/);
    }
    const result = [];
    for (const raw of items) {
        const item = String(raw ?? "").trim();
        if (!item || item.length > 1000 || result.includes(item)) continue;
        result.push(item);
    }
    return result.slice(0, 30);
}
function questionKind(row) {
    const stored = String(row.question_type || "").trim();
    if (["choice", "true_false", "fill", "multi_choice"].includes(stored)) return stored;
    return (String(row.option_c || "").trim() && String(row.option_d || "").trim()) ? "choice" : "true_false";
}
function normalizeChoiceLetters(value) {
    return [...new Set(String(value ?? "").toUpperCase().replace(/[^A-D]/g, ""))].sort().join("");
}
function allowedChoiceLetters(row) {
    return (String(row.option_c || "").trim() && String(row.option_d || "").trim()) ? "ABCD" : "AB";
}
function isQuestionAnswerCorrect(row, userAnswer) {
    const type = questionKind(row);
    const raw = userAnswer === null || userAnswer === undefined ? "" : String(userAnswer).trim();
    if (type === "fill") {
        if (!raw) return false;
        const normalized = normalizeFillAnswer(raw);
        return [row.answer, ...parseAcceptedAnswers(row.accepted_answers)].some((item) => normalizeFillAnswer(item) === normalized);
    }
    if (type === "multi_choice") {
        const normalized = normalizeChoiceLetters(raw);
        return normalized !== "" && normalized === normalizeChoiceLetters(row.answer);
    }
    return raw.toUpperCase() === String(row.answer || "").toUpperCase();
}

function validateQuestion(body) {
    const question = String(body.question || "").trim();
    const options = ["option_a", "option_b", "option_c", "option_d"].map(key => String(body[key] || "").trim());
    const subjectId = Number(body.subject_id);
    const topicId = body.topic_id === "" || body.topic_id === null || body.topic_id === undefined ? null : Number(body.topic_id);
    const hasC = Boolean(options[2]);
    const hasD = Boolean(options[3]);
    const rawType = String(body.question_type || "").trim().toLowerCase();
    let type;
    if (rawType === "choice" || rawType === "single") type = "choice";
    else if (rawType === "multi_choice" || rawType === "multi") type = "multi_choice";
    else if (rawType === "true_false" || rawType === "judge" || rawType === "boolean") type = "true_false";
    else if (rawType === "fill" || rawType === "fill_blank") type = "fill";
    else if (rawType === "") type = (hasC || hasD) ? "choice" : "true_false";
    else return null;
    if (!question || !Number.isInteger(subjectId) || subjectId < 1) return null;
    if (topicId !== null && (!Number.isInteger(topicId) || topicId < 1)) return null;
    const explanation = String(body.explanation || "").trim();
    if (type === "fill") {
        const answer = String(body.answer ?? "").trim();
        if (!answer || answer.length > 1000) return null;
        const canonical = normalizeFillAnswer(answer);
        const extras = parseAcceptedAnswers(body.accepted_answers).filter((item) => normalizeFillAnswer(item) !== canonical);
        const accepted = [answer, ...extras].slice(0, 30);
        return { question_type: "fill", question, option_a: "", option_b: "", option_c: "", option_d: "", answer, accepted_answers: JSON.stringify(accepted), explanation, subject_id: subjectId, topic_id: topicId };
    }
    if (type === "multi_choice") {
        if (!options[0] || !options[1] || hasC !== hasD) return null;
        const cleaned = String(body.answer || "").toUpperCase().replace(/[\s,，、;；]+/g, "");
        if (!cleaned || !/^[A-D]+$/.test(cleaned)) return null;
        const allowed = hasC ? "ABCD" : "AB";
        if ([...cleaned].some((letter) => !allowed.includes(letter))) return null;
        const answer = [...new Set(cleaned)].sort().join("");
        if (answer.length < 2) return null;
        return { question_type: "multi_choice", question, option_a: options[0], option_b: options[1], option_c: options[2], option_d: options[3], answer, accepted_answers: null, explanation, subject_id: subjectId, topic_id: topicId };
    }
    const answer = String(body.answer || "").toUpperCase();
    if (!options[0] || !options[1] || hasC !== hasD) return null;
    if (type === "true_false") {
        if (hasC || hasD || !["A", "B"].includes(answer)) return null;
    } else {
        const allowed = hasC ? ["A", "B", "C", "D"] : ["A", "B"];
        if (!allowed.includes(answer)) return null;
    }
    return { question_type: type, question, option_a: options[0], option_b: options[1], option_c: options[2], option_d: options[3], answer, accepted_answers: null, explanation, subject_id: subjectId, topic_id: topicId };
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
        const [rows] = await db.query("SELECT question_order, combo_sound_mode, combo_sound_id FROM user_preferences WHERE user_id = ? LIMIT 1", [req.session.user.id]);
        const [sounds] = await db.query("SELECT id, name, file_name, content_type FROM combo_sounds ORDER BY name, id");
        const [comboSoundRules] = await db.query("SELECT combo_count, sound_id FROM combo_sound_rules ORDER BY combo_count");
        const current = rows[0] || { question_order: "sequential", combo_sound_mode: "random", combo_sound_id: null };
        res.json({ success: true, data: { question_order: current.question_order, combo_sound_mode: current.combo_sound_mode, combo_sound_id: current.combo_sound_id, combo_sound_rules: comboSoundRules.map(rule => ({ combo_count: Number(rule.combo_count), sound_id: Number(rule.sound_id) })), sounds: sounds.map(sound => ({ id: Number(sound.id), name: sound.name, url: "/uploads/combo-sounds/" + encodeURIComponent(sound.file_name), content_type: sound.content_type })) } });
    } catch (error) { console.error("读取用户偏好失败：", error); res.status(500).json({ success: false, message: "读取用户设置失败，请确认已执行 migrations/006_user_preferences_and_combo_sounds.sql 和 migrations/007_combo_sound_rules.sql" }); }
});
app.put("/api/user/preferences", requireLogin, async (req, res) => {
    const questionOrder = String(req.body.question_order || "");
    const soundMode = String(req.body.combo_sound_mode || "");
    const soundId = req.body.combo_sound_id === null || req.body.combo_sound_id === "" || req.body.combo_sound_id === undefined ? null : Number(req.body.combo_sound_id);
    if (!["sequential", "random"].includes(questionOrder) || !["random", "selected", "default"].includes(soundMode) || (soundMode === "selected" && (!Number.isInteger(soundId) || soundId < 1))) return res.status(400).json({ success: false, message: "答题顺序或连击音效设置无效" });
    try {
        if (soundMode === "selected") { const [sounds] = await db.query("SELECT id FROM combo_sounds WHERE id = ? LIMIT 1", [soundId]); if (!sounds.length) return res.status(400).json({ success: false, message: "所选连击音效不存在" }); }
        await db.query("INSERT INTO user_preferences (user_id, question_order, combo_sound_mode, combo_sound_id) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE question_order = VALUES(question_order), combo_sound_mode = VALUES(combo_sound_mode), combo_sound_id = VALUES(combo_sound_id)", [req.session.user.id, questionOrder, soundMode, soundMode === "selected" ? soundId : null]);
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

        const favoritesOnly = req.query.favorites === "1";
        const subjectId = req.query.subject_id ? Number(req.query.subject_id) : null;
        const questionType = ["choice", "true_false", "fill", "multi_choice"].includes(String(req.query.type || "")) ? String(req.query.type) : "all";
        const requestedCount = Number(req.query.count);
        const requestedLimit = Number.isInteger(requestedCount) && requestedCount > 0 ? Math.min(requestedCount, 1000) : null;
        if (!favoritesOnly && subjectId === null) return res.status(400).json({ success: false, message: "请选择科目" });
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
        if (questionType === "choice") filters.push("question_type = 'choice'");
        if (questionType === "true_false") filters.push("question_type = 'true_false'");
        if (questionType === "fill") filters.push("question_type = 'fill'");
        if (questionType === "multi_choice") filters.push("question_type = 'multi_choice'");
        if (favoritesOnly) filters.push("EXISTS (SELECT 1 FROM user_favorites f WHERE f.user_id = ? AND f.question_id = questions.id)");
        if (favoritesOnly) filterParams.push(req.session.user.id);
        const subjectFilter = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
        const limit = requestedLimit || Math.min(Math.max(questionCount, 1), 1000);
        if (favoritesOnly) {
            [questions] = await db.query(
                `SELECT id, question, option_a, option_b, option_c, option_d, question_type, 1 AS is_favorite
                 FROM questions ${subjectFilter} ORDER BY ${orderMode === "random" ? "RAND()" : "id ASC"}${requestedLimit ? ` LIMIT ${limit}` : ""}`,
                filterParams
            );
        } else if (mode === "all" && !requestedLimit) {
            [questions] = await db.query(
                `SELECT id, question, option_a, option_b, option_c, option_d, question_type
                 FROM questions ${subjectFilter} ORDER BY ${orderMode === "random" ? "RAND()" : "id ASC"}`,
                filterParams
            );
        } else if (mode === "selected" && subjectId !== null) {
            const selectedFilters = ["selected.subject_id = ?", "q.is_active = 1"];
            const selectedParams = [subjectId];
            if (topicId !== null) { selectedFilters.push("q.topic_id = ?"); selectedParams.push(topicId); }
            [questions] = await db.query(
                `SELECT q.id, q.question, q.option_a, q.option_b, q.option_c, q.option_d, q.question_type
                 FROM subject_quiz_questions selected
                 JOIN questions q ON q.id = selected.question_id AND q.subject_id = selected.subject_id
                 WHERE ${selectedFilters.join(" AND ")} ORDER BY ${orderMode === "random" ? "RAND()" : "q.id ASC"}`,
                selectedParams
            );
        } else {
            if (orderMode === "random") {
                [questions] = await db.query(
                    `SELECT id, question, option_a, option_b, option_c, option_d, question_type
                     FROM questions ${subjectFilter} ORDER BY RAND() LIMIT ${limit}`,
                    filterParams
                );
            } else {
                [questions] = await db.query(
                    `SELECT id, question, option_a, option_b, option_c, option_d, question_type FROM (
                         SELECT id, question, option_a, option_b, option_c, option_d, question_type
                         FROM questions ${subjectFilter} ORDER BY RAND() LIMIT ${limit}
                     ) AS sampled_questions ORDER BY id ASC`,
                    filterParams
                );
            }
        }

        if (requestedLimit && questions.length > requestedLimit) questions = questions.slice(0, requestedLimit);
        if (!favoritesOnly) {
            const ids = questions.map(item => Number(item.id));
            if (ids.length) {
                const [favoriteRows] = await db.query("SELECT question_id FROM user_favorites WHERE user_id = ? AND question_id IN (" + ids.map(() => "?").join(",") + ")", [req.session.user.id, ...ids]);
                const favoriteIds = new Set(favoriteRows.map(row => Number(row.question_id)));
                questions.forEach(item => { item.is_favorite = favoriteIds.has(Number(item.id)) ? 1 : 0; });
            }
        }
        res.json({ success: true, data: questions });

    } catch (error) {

        console.error("获取题目失败：", error);

        res.status(500).json({
            success: false,
            message: "获取题目失败"
        });
    }
});

app.get("/api/favorites", requireLogin, async (req, res) => {
    try {
        const [rows] = await db.query(
            `SELECT q.id AS question_id, q.subject_id, s.name AS subject_name, q.topic_id, t.name AS topic_name,
                    q.question, q.option_a, q.option_b, q.option_c, q.option_d, q.question_type, q.explanation, f.created_at
             FROM user_favorites f JOIN questions q ON q.id = f.question_id
             JOIN subjects s ON s.id = q.subject_id LEFT JOIN topics t ON t.id = q.topic_id
             WHERE f.user_id = ? AND q.is_active = 1 ORDER BY f.created_at DESC`,
            [req.session.user.id]
        );
        res.json({ success: true, data: rows });
    } catch (error) { console.error("读取收藏题目失败：", error); res.status(500).json({ success: false, message: "读取收藏夹失败，请确认已执行 migrations/013_learning_features.sql" }); }
});

app.post("/api/questions/:questionId/favorite", requireLogin, async (req, res) => {
    const questionId = Number(req.params.questionId);
    const favorite = req.body.favorite !== false;
    if (!Number.isInteger(questionId) || questionId < 1) return res.status(400).json({ success: false, message: "题目编号无效" });
    try {
        const [questions] = await db.query("SELECT id FROM questions WHERE id = ? AND is_active = 1 LIMIT 1", [questionId]);
        if (!questions.length) return res.status(404).json({ success: false, message: "题目不存在或已归档" });
        if (favorite) await db.query("INSERT IGNORE INTO user_favorites (user_id, question_id) VALUES (?, ?)", [req.session.user.id, questionId]);
        else await db.query("DELETE FROM user_favorites WHERE user_id = ? AND question_id = ?", [req.session.user.id, questionId]);
        res.json({ success: true, is_favorite: favorite });
    } catch (error) { console.error("更新收藏状态失败：", error); res.status(500).json({ success: false, message: "更新收藏失败，请确认已执行 migrations/013_learning_features.sql" }); }
});

// 单题校验在服务器端完成，不向题目列表暴露正确答案
app.post("/api/questions/:questionId/check", async (req, res) => {
    if (!req.session.user) return res.status(401).json({ success: false, message: "请先登录" });
    try {
        const questionId = Number(req.params.questionId);
        const rawAnswer = req.body.answer === null || req.body.answer === undefined ? "" : String(req.body.answer).trim().slice(0, 1000);
        if (!Number.isInteger(questionId) || questionId < 1) {
            return res.status(400).json({ success: false, message: "题目编号无效" });
        }
        const [rows] = await db.query("SELECT answer, option_c, option_d, question_type, accepted_answers FROM questions WHERE id = ? LIMIT 1", [questionId]);
        if (!rows.length) return res.status(404).json({ success: false, message: "题目不存在" });
        const row = rows[0];
        const type = questionKind(row);
        let answer;
        if (type === "fill") {
            if (!rawAnswer) return res.status(400).json({ success: false, message: "请填写答案" });
            answer = rawAnswer;
        } else if (type === "multi_choice") {
            const cleaned = rawAnswer.toUpperCase().replace(/[\s,，、;；]+/g, "");
            if (!cleaned || !/^[A-D]+$/.test(cleaned)) return res.status(400).json({ success: false, message: "多选答案格式无效" });
            const allowed = allowedChoiceLetters(row);
            if ([...cleaned].some((letter) => !allowed.includes(letter))) return res.status(400).json({ success: false, message: "该题没有此选项" });
            answer = normalizeChoiceLetters(cleaned);
            if (answer.length < 2) return res.status(400).json({ success: false, message: "多选题请至少选择两个选项" });
        } else {
            answer = rawAnswer.toUpperCase();
            if (!["A", "B", "C", "D"].includes(answer)) {
                return res.status(400).json({ success: false, message: "题目编号或答案无效" });
            }
            if ((answer === "C" && !String(row.option_c || "").trim()) || (answer === "D" && !String(row.option_d || "").trim())) return res.status(400).json({ success: false, message: "该题没有此选项" });
        }
        const isCorrect = isQuestionAnswerCorrect(row, answer);
        if (!isCorrect) {
            await db.query(
                `INSERT INTO user_wrong_answers (user_id, question_id, user_answer) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE user_answer = VALUES(user_answer), created_at = CURRENT_TIMESTAMP`,
                [req.session.user.id, questionId, answer]
            );
            await db.query(
                `INSERT INTO user_question_progress (user_id, question_id, mastered, attempt_count, correct_count, last_attempt_at, next_review_at)
                 VALUES (?, ?, 0, 1, 0, NOW(), NOW())
                 ON DUPLICATE KEY UPDATE attempt_count = attempt_count + 1, last_attempt_at = NOW(), mastered = 0, next_review_at = NOW(), review_count = 0, updated_at = CURRENT_TIMESTAMP`,
                [req.session.user.id, questionId]
            );
        } else {
            await db.query("UPDATE user_question_progress SET attempt_count = attempt_count + 1, correct_count = correct_count + 1, last_attempt_at = NOW(), updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND question_id = ?", [req.session.user.id, questionId]);
        }
        res.json({ success: true, is_correct: isCorrect, correct_answer: row.answer });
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
        const rawAnswers = req.body.answers;

        // 检查参数
        if (!Array.isArray(rawAnswers)) {
            return res.status(400).json({
                success: false,
                message: "提交的数据格式不正确"
            });
        }

        if (rawAnswers.length === 0) {
            return res.status(400).json({
                success: false,
                message: "没有提交任何答案"
            });
        }

        if (rawAnswers.length > 1000) {
            return res.status(400).json({
                success: false,
                message: "单次提交的题目不能超过 1000 道"
            });
        }

        // 同一道题重复提交只计一次，避免靠重复题目拉高得分。
        const submittedAnswers = new Map();
        for (const item of rawAnswers) {
            if (!item || typeof item !== "object") {
                return res.status(400).json({
                    success: false,
                    message: "提交的数据格式不正确"
                });
            }
            const questionId = Number(item.question_id);
            if (!Number.isInteger(questionId) || questionId < 1) {
                return res.status(400).json({
                    success: false,
                    message: "提交的题目编号无效"
                });
            }
            if (submittedAnswers.has(questionId)) continue;
            const rawAnswer = item.answer ?? item.user_answer;
            const trimmed = rawAnswer === null || rawAnswer === undefined ? "" : String(rawAnswer).trim().slice(0, 1000);
            submittedAnswers.set(questionId, trimmed === "" ? null : trimmed);
        }

        // 获取本次提交涉及的所有题目
        const questionIds = [...submittedAnswers.keys()];

        const placeholders = questionIds.map(() => "?").join(",");

        // 开启事务
        await connection.beginTransaction();

        const [questions] = await connection.query(
            `
            SELECT
                id,
                answer,
                option_c,
                option_d,
                question_type,
                accepted_answers
            FROM questions
            WHERE id IN (${placeholders})
            `,
            questionIds
        );

        if (!questions.length) {
            await connection.rollback();
            return res.status(400).json({
                success: false,
                message: "提交的题目不存在，请刷新后重新作答"
            });
        }

        // 创建正确答案映射
        const answerMap = new Map(questions.map(question => [Number(question.id), question]));

        // 开始判分
        let correctCount = 0;

        const resultDetails = [];

        for (const questionId of questionIds) {
            if (!answerMap.has(questionId)) continue;
            const question = answerMap.get(questionId);
            const correctAnswer = question.answer;
            const rawUserAnswer = submittedAnswers.get(questionId);
            const kind = questionKind(question);
            const userAnswer = rawUserAnswer === null ? null : (kind === "fill" ? rawUserAnswer : (kind === "multi_choice" ? normalizeChoiceLetters(rawUserAnswer) : String(rawUserAnswer).toUpperCase()));
            const isCorrect = userAnswer !== null && isQuestionAnswerCorrect(question, userAnswer);

            if (isCorrect) {
                correctCount++;
            }

            resultDetails.push({
                question_id: questionId,
                user_answer: userAnswer,
                correct_answer: correctAnswer,
                is_correct: isCorrect
            });
        }

        // 总题数为本次实际参与判分的题目数量
        const totalQuestions = resultDetails.length;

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

        // 保存每一道题的答题记录（分批写入，避免逐条往返数据库）
        const writeChunkSize = 200;
        for (let start = 0; start < resultDetails.length; start += writeChunkSize) {
            const chunk = resultDetails.slice(start, start + writeChunkSize);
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
                VALUES ${chunk.map(() => "(?, ?, ?, ?, ?)").join(", ")}
                `,
                chunk.flatMap(item => [examId, item.question_id, item.user_answer, item.correct_answer, item.is_correct])
            );
        }

        const examMode = req.body.mode === "exam";
        const correctIds = resultDetails.filter(item => item.is_correct).map(item => item.question_id);
        const wrongIds = resultDetails.filter(item => !item.is_correct).map(item => item.question_id);

        for (let start = 0; start < correctIds.length; start += writeChunkSize) {
            const chunk = correctIds.slice(start, start + writeChunkSize);
            await connection.query(
                `UPDATE user_question_progress
                 SET attempt_count = attempt_count + 1, correct_count = correct_count + 1,
                     last_attempt_at = NOW(), updated_at = CURRENT_TIMESTAMP
                 WHERE user_id = ? AND question_id IN (${chunk.map(() => "?").join(", ")})`,
                [req.session.user.id, ...chunk]
            );
        }

        for (let start = 0; start < wrongIds.length; start += writeChunkSize) {
            const chunk = wrongIds.slice(start, start + writeChunkSize);
            const values = chunk.map(() => "(?, ?, 0, 1, 0, NOW(), NOW(), 0)").join(", ");
            const progressParams = chunk.flatMap(questionId => [req.session.user.id, questionId]);
            if (examMode) {
                await connection.query(
                    `INSERT INTO user_question_progress (user_id, question_id, mastered, attempt_count, correct_count, last_attempt_at, next_review_at, review_count)
                     VALUES ${values}
                     ON DUPLICATE KEY UPDATE attempt_count = attempt_count + 1, last_attempt_at = NOW(), mastered = 0, next_review_at = NOW(), review_count = 0, updated_at = CURRENT_TIMESTAMP`,
                    progressParams
                );
            } else {
                await connection.query(
                    `INSERT INTO user_question_progress (user_id, question_id, mastered, attempt_count, correct_count, last_attempt_at, next_review_at, review_count)
                     VALUES ${values}
                     ON DUPLICATE KEY UPDATE attempt_count = GREATEST(attempt_count, 1), mastered = 0, last_attempt_at = NOW(), next_review_at = NOW(), review_count = 0, updated_at = CURRENT_TIMESTAMP`,
                    progressParams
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
                    q.option_c, q.option_d, q.question_type, q.explanation,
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

// 全站排行榜：按平均分排名（同分比较最高分、考试次数），并返回当前用户名次。
// 不再累加历史总分，避免多考几次就把名次刷高。
app.get("/api/leaderboard", requireLogin, async (req, res) => {
    try {
        const [rows] = await db.query(
            `SELECT u.id AS user_id, u.username, u.avatar_url,
                    COUNT(e.id) AS exam_count,
                    ROUND(AVG(e.score), 1) AS average_score,
                    MAX(e.score) AS best_score
             FROM users u
             JOIN exam_records e ON e.user_id = u.id
             GROUP BY u.id, u.username, u.avatar_url
             ORDER BY AVG(e.score) DESC, MAX(e.score) DESC, COUNT(e.id) DESC, u.username ASC`
        );
        const ranked = rows.map((row, index) => ({
            ...row,
            exam_count: Number(row.exam_count),
            average_score: Number(row.average_score),
            best_score: Number(row.best_score),
            rank: index + 1
        }));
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
                    wrong_rows.option_c, wrong_rows.option_d, wrong_rows.question_type, wrong_rows.explanation,
                    wrong_rows.user_answer, wrong_rows.correct_answer,
                    COALESCE(progress.review_count, 0) AS review_count, progress.next_review_at,
                    CASE WHEN progress.next_review_at IS NULL OR progress.next_review_at <= NOW() THEN 1 ELSE 0 END AS review_due
             FROM (
                 SELECT ar.exam_id, er.created_at AS exam_date, ar.question_id, q.question,
                        q.option_a, q.option_b, q.option_c, q.option_d, q.question_type, q.explanation,
                        ar.user_answer, ar.correct_answer, ar.id AS record_id
                 FROM answer_records ar
                 JOIN exam_records er ON er.id = ar.exam_id
                 JOIN questions q ON q.id = ar.question_id
                 WHERE er.user_id = ? AND ar.is_correct = 0
                 UNION ALL
                 SELECT NULL AS exam_id, wa.created_at AS exam_date, wa.question_id, q.question,
                        q.option_a, q.option_b, q.option_c, q.option_d, q.question_type, q.explanation,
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
             LEFT JOIN user_question_progress progress ON progress.user_id = ? AND progress.question_id = wrong_rows.question_id
             WHERE COALESCE(progress.mastered, 0) = 0
             ORDER BY CASE WHEN progress.next_review_at IS NULL OR progress.next_review_at <= NOW() THEN 0 ELSE 1 END,
                      progress.next_review_at ASC, wrong_rows.exam_date DESC, wrong_rows.exam_id DESC, wrong_rows.record_id ASC`,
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
        const rawAnswer = req.body.answer === null || req.body.answer === undefined ? "" : String(req.body.answer).trim().slice(0, 1000);
        if (!Number.isInteger(questionId) || questionId < 1) {
            return res.status(400).json({ success: false, message: "题目编号无效" });
        }
        const [rows] = await db.query(
            `SELECT q.answer, q.option_c, q.option_d, q.question_type, q.accepted_answers FROM questions q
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
        const row = rows[0];
        const kind = questionKind(row);
        let answer;
        if (kind === "fill") {
            if (!rawAnswer) return res.status(400).json({ success: false, message: "请填写答案" });
            answer = rawAnswer;
        } else if (kind === "multi_choice") {
            const cleaned = rawAnswer.toUpperCase().replace(/[\s,，、;；]+/g, "");
            if (!cleaned || !/^[A-D]+$/.test(cleaned)) return res.status(400).json({ success: false, message: "多选答案格式无效" });
            const allowed = allowedChoiceLetters(row);
            if ([...cleaned].some((letter) => !allowed.includes(letter))) return res.status(400).json({ success: false, message: "该题没有此选项" });
            answer = normalizeChoiceLetters(cleaned);
            if (answer.length < 2) return res.status(400).json({ success: false, message: "多选题请至少选择两个选项" });
        } else {
            answer = rawAnswer.toUpperCase();
            if (!["A", "B", "C", "D"].includes(answer)) return res.status(400).json({ success: false, message: "题目编号或答案无效" });
            if ((answer === "C" && !String(row.option_c || "").trim()) || (answer === "D" && !String(row.option_d || "").trim())) return res.status(400).json({ success: false, message: "该题没有此选项" });
        }
        const isCorrect = isQuestionAnswerCorrect(row, answer);
        // 错题本口径：答对一次即标记掌握并移出错题本；之后再次答错会由判题接口重新加回。
        const reviewCount = isCorrect ? 3 : 0;
        const mastered = isCorrect;
        const nextReviewAt = isCorrect ? null : new Date();
        await db.query(
            `INSERT INTO user_question_progress
                 (user_id, question_id, mastered, attempt_count, correct_count, last_attempt_at, next_review_at, review_count)
             VALUES (?, ?, ?, 1, ?, NOW(), ?, ?)
             ON DUPLICATE KEY UPDATE
                 mastered = VALUES(mastered), attempt_count = attempt_count + 1,
                 correct_count = correct_count + VALUES(correct_count), last_attempt_at = NOW(),
                 next_review_at = VALUES(next_review_at), review_count = VALUES(review_count),
                 updated_at = CURRENT_TIMESTAMP`,
            [req.session.user.id, questionId, mastered ? 1 : 0, isCorrect ? 1 : 0, nextReviewAt, reviewCount]
        );
        res.json({ success: true, is_correct: isCorrect, correct_answer: row.answer, review_count: reviewCount, mastered, next_review_at: nextReviewAt });
    } catch (error) {
        console.error("提交错题练习失败：", error);
        res.status(500).json({ success: false, message: "练习结果保存失败，请确认数据库迁移已执行" });
    }
});

app.get("/api/user/learning-stats", requireLogin, async (req, res) => {
    try {
        const userId = req.session.user.id;
        const [[summary]] = await db.query(
            `SELECT COUNT(DISTINCT e.id) AS exam_count, COALESCE(SUM(ar.is_correct), 0) AS correct_count, COUNT(ar.id) AS answer_count
             FROM exam_records e LEFT JOIN answer_records ar ON ar.exam_id = e.id WHERE e.user_id = ?`, [userId]
        );
        const [[reviews]] = await db.query(
            `SELECT COUNT(*) AS unresolved_count,
                    SUM(CASE WHEN p.next_review_at IS NULL OR p.next_review_at <= NOW() THEN 1 ELSE 0 END) AS due_count
             FROM user_question_progress p WHERE p.user_id = ? AND p.mastered = 0 AND p.attempt_count > 0`, [userId]
        );
        const [weakSubjects] = await db.query(
            `SELECT s.id AS subject_id, s.name AS subject_name, COUNT(ar.id) AS answered_count,
                    SUM(ar.is_correct = 0) AS wrong_count, ROUND(100 * SUM(ar.is_correct) / NULLIF(COUNT(ar.id), 0)) AS accuracy
             FROM answer_records ar JOIN exam_records e ON e.id = ar.exam_id
             JOIN questions q ON q.id = ar.question_id JOIN subjects s ON s.id = q.subject_id
             WHERE e.user_id = ? GROUP BY s.id, s.name ORDER BY accuracy ASC, answered_count DESC LIMIT 5`, [userId]
        );
        const [weakQuestions] = await db.query(
            `SELECT p.question_id, q.question, s.name AS subject_name, t.name AS topic_name,
                    p.attempt_count, p.correct_count, p.review_count, p.next_review_at,
                    ROUND(100 * p.correct_count / NULLIF(p.attempt_count, 0)) AS accuracy
             FROM user_question_progress p JOIN questions q ON q.id = p.question_id
             JOIN subjects s ON s.id = q.subject_id LEFT JOIN topics t ON t.id = q.topic_id
             WHERE p.user_id = ? AND p.mastered = 0 AND p.attempt_count > 0
             ORDER BY (p.next_review_at IS NULL OR p.next_review_at <= NOW()) DESC, accuracy ASC, p.attempt_count DESC LIMIT 8`, [userId]
        );
        res.json({ success: true, data: {
            exam_count: Number(summary.exam_count || 0), answer_count: Number(summary.answer_count || 0),
            correct_count: Number(summary.correct_count || 0), unresolved_count: Number(reviews.unresolved_count || 0),
            due_count: Number(reviews.due_count || 0), weak_subjects: weakSubjects, weak_questions: weakQuestions
        }});
    } catch (error) { console.error("读取学习分析失败：", error); res.status(500).json({ success: false, message: "读取学习分析失败，请确认已执行 migrations/013_learning_features.sql" }); }
});

// 把个人备份里的时间值（ISO 字符串或 Date）转成 MySQL DATETIME 字符串（按服务器本地时区），
// 避免旧版备份里的 ISO 字符串（如 2026-12-14T11:54:55.000Z）写入 DATETIME 列时报错。
function toMysqlDateTime(value) {
    if (value === null || value === undefined || value === "") return null;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    const pad = number => String(number).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

app.get("/api/user/backup", requireLogin, async (req, res) => {
    try {
        const userId = req.session.user.id;
        const [[preferences]] = await db.query("SELECT question_order, combo_sound_mode, combo_sound_id FROM user_preferences WHERE user_id = ? LIMIT 1", [userId]);
        const [favorites] = await db.query("SELECT question_id FROM user_favorites WHERE user_id = ? ORDER BY question_id", [userId]);
        const [wrongAnswers] = await db.query("SELECT question_id, user_answer FROM user_wrong_answers WHERE user_id = ? ORDER BY question_id", [userId]);
        const [progress] = await db.query("SELECT question_id, mastered, attempt_count, correct_count, DATE_FORMAT(next_review_at, '%Y-%m-%d %H:%i:%s') AS next_review_at, review_count FROM user_question_progress WHERE user_id = ? ORDER BY question_id", [userId]);
        res.json({ success: true, data: { format: "quiz-user-backup", version: 1, exported_at: new Date().toISOString(), preferences: preferences || { question_order: "sequential", combo_sound_mode: "random", combo_sound_id: null }, favorites: favorites.map(row => Number(row.question_id)), wrong_answers: wrongAnswers, progress } });
    } catch (error) { console.error("导出个人备份失败：", error); res.status(500).json({ success: false, message: "导出个人备份失败，请确认已执行 migrations/013_learning_features.sql" }); }
});

app.post("/api/user/backup/restore", requireLogin, async (req, res) => {
    const backup = req.body;
    if (!backup || backup.format !== "quiz-user-backup" || backup.version !== 1) return res.status(400).json({ success: false, message: "备份文件格式或版本无效" });
    const favorites = Array.isArray(backup.favorites) ? [...new Set(backup.favorites.map(Number))] : [];
    const wrongAnswers = Array.isArray(backup.wrong_answers) ? backup.wrong_answers.slice(0, 10000) : [];
    const progress = Array.isArray(backup.progress) ? backup.progress.slice(0, 10000) : [];
    if (wrongAnswers.some(row => !row || typeof row !== "object") || progress.some(row => !row || typeof row !== "object")) return res.status(400).json({ success: false, message: "备份中的复习数据格式无效" });
    const questionIds = [...favorites, ...wrongAnswers.map(row => Number(row.question_id)), ...progress.map(row => Number(row.question_id))];
    if (favorites.length > 10000 || (backup.wrong_answers?.length || 0) > 10000 || (backup.progress?.length || 0) > 10000 || questionIds.some(id => !Number.isInteger(id) || id < 1)) return res.status(400).json({ success: false, message: "备份中的题目数据无效或过多" });
    const userId = req.session.user.id;
    let connection;
    try {
        connection = await db.getConnection(); await connection.beginTransaction();
        for (const questionId of favorites) await connection.query("INSERT IGNORE INTO user_favorites (user_id, question_id) SELECT ?, id FROM questions WHERE id = ? AND is_active = 1", [userId, questionId]);
        for (const row of wrongAnswers) {
            let answer = String(row.user_answer ?? "").trim().slice(0, 1000) || "A";
            if (answer.length === 1) answer = answer.toUpperCase();
            await connection.query("INSERT IGNORE INTO user_wrong_answers (user_id, question_id, user_answer) SELECT ?, id, ? FROM questions WHERE id = ?", [userId, answer, Number(row.question_id)]);
        }
        for (const row of progress) {
            const questionId = Number(row.question_id), attempts = Math.min(Math.max(Number(row.attempt_count) || 0, 0), 1000000);
            const reviewCount = Math.min(Math.max(Number(row.review_count) || 0, 0), 3), correct = Math.min(Math.max(Number(row.correct_count) || 0, 0), attempts);
            const mastered = Boolean(row.mastered) && reviewCount >= 3 ? 1 : 0;
            await connection.query(
                `INSERT INTO user_question_progress (user_id, question_id, mastered, attempt_count, correct_count, next_review_at, review_count)
                 SELECT ?, q.id, ?, ?, ?, ?, ? FROM questions q WHERE q.id = ?
                 ON DUPLICATE KEY UPDATE mastered = GREATEST(mastered, VALUES(mastered)), attempt_count = GREATEST(attempt_count, VALUES(attempt_count)),
                    correct_count = GREATEST(correct_count, VALUES(correct_count)), next_review_at = COALESCE(next_review_at, VALUES(next_review_at)),
                    review_count = GREATEST(review_count, VALUES(review_count))`,
                [userId, mastered, attempts, correct, toMysqlDateTime(row.next_review_at), reviewCount, questionId]
            );
        }
        const prefs = backup.preferences || {};
        if (["sequential", "random"].includes(prefs.question_order) && ["random", "selected", "default"].includes(prefs.combo_sound_mode)) {
            let soundId = null;
            if (prefs.combo_sound_mode === "selected") {
                const candidate = Number(prefs.combo_sound_id);
                if (Number.isInteger(candidate) && candidate > 0) { const [sounds] = await connection.query("SELECT id FROM combo_sounds WHERE id = ? LIMIT 1", [candidate]); if (sounds.length) soundId = candidate; }
            }
            const soundMode = prefs.combo_sound_mode === "selected" && !soundId ? "random" : prefs.combo_sound_mode;
            await connection.query("INSERT INTO user_preferences (user_id, question_order, combo_sound_mode, combo_sound_id) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE question_order = VALUES(question_order), combo_sound_mode = VALUES(combo_sound_mode), combo_sound_id = VALUES(combo_sound_id)", [userId, prefs.question_order, soundMode, soundId]);
        }
        await connection.commit(); res.json({ success: true, message: "个人数据已合并恢复；成绩记录保持不变" });
    } catch (error) { if (connection) await connection.rollback().catch(() => {}); console.error("恢复个人备份失败：", error); res.status(500).json({ success: false, message: "恢复备份失败，请确认题目数据仍存在且迁移已执行" }); }
    finally { if (connection) connection.release(); }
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

app.get("/api/admin/question-bank/backup", requireAdmin, async (_req, res) => {
    try {
        const [subjects] = await db.query("SELECT id, name, description FROM subjects ORDER BY id");
        const [topics] = await db.query("SELECT t.id, s.name AS subject_name, t.name, t.description, t.sort_order FROM topics t JOIN subjects s ON s.id = t.subject_id ORDER BY t.subject_id, t.sort_order, t.id");
        const [questions] = await db.query(
            `SELECT s.name AS subject_name, t.name AS topic_name, q.question, q.option_a, q.option_b, q.option_c, q.option_d, q.answer, q.question_type, q.accepted_answers, q.explanation, q.is_active
             FROM questions q JOIN subjects s ON s.id = q.subject_id LEFT JOIN topics t ON t.id = q.topic_id ORDER BY q.id`
        );
        const [quizSettings] = await db.query("SELECT s.name AS subject_name, cfg.selection_mode, cfg.question_count FROM subject_quiz_settings cfg JOIN subjects s ON s.id = cfg.subject_id ORDER BY s.id");
        const [selectedQuestions] = await db.query("SELECT s.name AS subject_name, q.question FROM subject_quiz_questions selected JOIN subjects s ON s.id = selected.subject_id JOIN questions q ON q.id = selected.question_id ORDER BY s.id, q.id");
        res.json({ success: true, data: { format: "quiz-question-bank", version: 1, exported_at: new Date().toISOString(), subjects, topics, questions, quiz_settings: quizSettings, selected_questions: selectedQuestions } });
    } catch (error) { console.error("导出题库备份失败：", error); res.status(500).json({ success: false, message: "导出题库备份失败" }); }
});

app.post("/api/admin/question-bank/restore", requireAdmin, async (req, res) => {
    const backup = req.body;
    if (!backup || backup.format !== "quiz-question-bank" || backup.version !== 1 || !Array.isArray(backup.subjects) || !Array.isArray(backup.topics) || !Array.isArray(backup.questions) || backup.questions.length > 10000 || backup.subjects.length > 500 || backup.topics.length > 5000 || (backup.quiz_settings && !Array.isArray(backup.quiz_settings)) || (backup.selected_questions && !Array.isArray(backup.selected_questions)) || (backup.quiz_settings?.length || 0) > 500 || (backup.selected_questions?.length || 0) > 10000) return res.status(400).json({ success: false, message: "题库备份格式无效或数据量过大" });
    let connection;
    try {
        connection = await db.getConnection(); await connection.beginTransaction();
        const subjectIds = new Map();
        for (const subject of backup.subjects) {
            const name = String(subject.name || "").trim();
            if (!name || name.length > 100) throw new Error("备份中包含无效科目名称");
            const [existing] = await connection.query("SELECT id FROM subjects WHERE name = ? LIMIT 1", [name]);
            if (existing.length) subjectIds.set(name, Number(existing[0].id));
            else { const [created] = await connection.query("INSERT INTO subjects (name, description) VALUES (?, ?)", [name, String(subject.description || "").slice(0, 255)]); subjectIds.set(name, Number(created.insertId)); }
        }
        const topicIds = new Map();
        for (const topic of backup.topics) {
            const subjectName = String(topic.subject_name || "").trim(), name = String(topic.name || "").trim(), subjectId = subjectIds.get(subjectName);
            if (!subjectId || !name || name.length > 100) throw new Error("备份中包含无效目录或关联科目");
            const [existing] = await connection.query("SELECT id FROM topics WHERE subject_id = ? AND name = ? LIMIT 1", [subjectId, name]);
            if (existing.length) topicIds.set(`${subjectName}\u0000${name}`, Number(existing[0].id));
            else { const [created] = await connection.query("INSERT INTO topics (subject_id, name, description, sort_order) VALUES (?, ?, ?, ?)", [subjectId, name, String(topic.description || "").slice(0, 255), Number(topic.sort_order) || 0]); topicIds.set(`${subjectName}\u0000${name}`, Number(created.insertId)); }
        }
        let imported = 0, skipped = 0;
        for (const row of backup.questions) {
            const subjectName = String(row.subject_name || "").trim(), subjectId = subjectIds.get(subjectName);
            const topicName = String(row.topic_name || "").trim(), topicId = topicName ? topicIds.get(`${subjectName}\u0000${topicName}`) : null;
            if (!subjectId || (topicName && !topicId)) throw new Error("备份題目关联的科目或目录不存在");
            const q = validateQuestion({ ...row, subject_id: subjectId, topic_id: topicId || null });
            if (!q) throw new Error("题库备份中包含无效题目：" + String(row.question || "（题干为空）").slice(0, 60));
            const [existing] = await connection.query("SELECT id FROM questions WHERE subject_id = ? AND question = ? LIMIT 1", [subjectId, q.question]);
            if (existing.length) { skipped++; continue; }
            await connection.query("INSERT INTO questions (subject_id, topic_id, question, option_a, option_b, option_c, option_d, answer, question_type, accepted_answers, explanation, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [q.subject_id, q.topic_id, q.question, q.option_a, q.option_b, q.option_c, q.option_d, q.answer, q.question_type, q.accepted_answers, q.explanation, Number(row.is_active) === 0 ? 0 : 1]);
            imported++;
        }
        for (const setting of backup.quiz_settings || []) {
            const subjectId = subjectIds.get(String(setting.subject_name || "").trim());
            const selectionMode = String(setting.selection_mode || "random"), questionCount = Number(setting.question_count);
            if (!subjectId || !["random", "all", "selected"].includes(selectionMode) || !Number.isInteger(questionCount) || questionCount < 1 || questionCount > 1000) throw new Error("备份中的科目出题设置无效");
            await connection.query("INSERT INTO subject_quiz_settings (subject_id, selection_mode, question_count) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE selection_mode = VALUES(selection_mode), question_count = VALUES(question_count)", [subjectId, selectionMode, questionCount]);
        }
        if (Array.isArray(backup.selected_questions)) {
            for (const subjectName of subjectIds.keys()) await connection.query("DELETE FROM subject_quiz_questions WHERE subject_id = ?", [subjectIds.get(subjectName)]);
            for (const selected of backup.selected_questions) {
                const subjectId = subjectIds.get(String(selected.subject_name || "").trim()), questionText = String(selected.question || "").trim();
                if (!subjectId || !questionText) throw new Error("备份中的手动题单无效");
                await connection.query("INSERT IGNORE INTO subject_quiz_questions (subject_id, question_id) SELECT ?, id FROM questions WHERE subject_id = ? AND question = ?", [subjectId, subjectId, questionText]);
            }
        }
        await connection.commit(); res.json({ success: true, imported, skipped, message: `恢复完成：新增 ${imported} 道题，跳过重复题目 ${skipped} 道` });
    } catch (error) { if (connection) await connection.rollback().catch(() => {}); console.error("恢复题库备份失败：", error); res.status(400).json({ success: false, message: error.message || "恢复题库失败" }); }
    finally { if (connection) connection.release(); }
});

app.post("/api/admin/questions/import", requireAdmin, async (req, res) => {
    const subjectId = Number(req.body.subject_id), topicId = req.body.topic_id ? Number(req.body.topic_id) : null;
    const rows = req.body.questions;
    if (!Number.isInteger(subjectId) || subjectId < 1 || (topicId !== null && (!Number.isInteger(topicId) || topicId < 1)) || !Array.isArray(rows) || !rows.length || rows.length > 1000) return res.status(400).json({ success: false, message: "请选择有效科目，并导入 1 至 1000 道题" });
    let connection;
    try {
        connection = await db.getConnection(); await connection.beginTransaction();
        const [subjects] = await connection.query("SELECT id FROM subjects WHERE id = ? LIMIT 1", [subjectId]);
        if (!subjects.length) { await connection.rollback(); return res.status(400).json({ success: false, message: "所选科目不存在" }); }
        if (topicId !== null) { const [topics] = await connection.query("SELECT id FROM topics WHERE id = ? AND subject_id = ? LIMIT 1", [topicId, subjectId]); if (!topics.length) { await connection.rollback(); return res.status(400).json({ success: false, message: "所选目录不属于当前科目" }); } }
        const invalid = [];
        const questions = rows.map((row, index) => {
            const item = validateQuestion({ ...row, subject_id: subjectId, topic_id: topicId });
            if (!item) invalid.push(index + 1);
            return item;
        });
        if (invalid.length) { await connection.rollback(); return res.status(400).json({ success: false, invalid_rows: invalid, message: `第 ${invalid.slice(0, 20).join("、")} 行题目字段无效，请检查题干、选项和答案` }); }
        let imported = 0, skipped = 0;
        for (const q of questions) {
            const [existing] = await connection.query("SELECT id FROM questions WHERE subject_id = ? AND question = ? LIMIT 1", [subjectId, q.question]);
            if (existing.length) { skipped++; continue; }
            await connection.query("INSERT INTO questions (subject_id, topic_id, question, option_a, option_b, option_c, option_d, answer, question_type, accepted_answers, explanation) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [q.subject_id, q.topic_id, q.question, q.option_a, q.option_b, q.option_c, q.option_d, q.answer, q.question_type, q.accepted_answers, q.explanation]);
            imported++;
        }
        await connection.commit(); res.json({ success: true, imported, skipped, message: `导入完成：新增 ${imported} 道题，跳过重复题目 ${skipped} 道` });
    } catch (error) { if (connection) await connection.rollback().catch(() => {}); console.error("批量导入题目失败：", error); res.status(500).json({ success: false, message: "批量导入题目失败" }); }
    finally { if (connection) connection.release(); }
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
            "SELECT q.id, q.subject_id, q.topic_id, t.name AS topic_name, q.question, q.option_a, q.option_b, q.option_c, q.option_d, q.answer, q.question_type, q.accepted_answers, q.explanation, q.is_active " +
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
        const [result] = await db.query("INSERT INTO questions (subject_id, topic_id, question, option_a, option_b, option_c, option_d, answer, question_type, accepted_answers, explanation) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [q.subject_id,q.topic_id,q.question,q.option_a,q.option_b,q.option_c,q.option_d,q.answer,q.question_type,q.accepted_answers,q.explanation]);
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
        const [result] = await db.query("UPDATE questions SET subject_id=?, topic_id=?, question=?, option_a=?, option_b=?, option_c=?, option_d=?, answer=?, question_type=?, accepted_answers=?, explanation=? WHERE id=?", [q.subject_id,q.topic_id,q.question,q.option_a,q.option_b,q.option_c,q.option_d,q.answer,q.question_type,q.accepted_answers,q.explanation,id]);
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
// 高考冲刺专区
// ====================
const SPRINT_SUBJECTS = ["语文", "数学", "英语", "专业课", "其他"];
const SPRINT_PRIORITIES = ["high", "medium", "low"];
const SPRINT_GOAL_LEVELS = ["target", "reach", "match", "safety"];
const SPRINT_PLAN_TYPES = ["standard", "minimum", "saturday", "sunday"];
const SPRINT_LOSS_TYPES = ["A", "B", "C"];
const SPRINT_DEFAULT_SETTINGS = { exam_name: "2027年重庆高职分类考试", exam_date: "2027-03-15", target_score: null, target_school: "" };

function sprintToday() {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const part = type => parts.find(item => item.type === type)?.value;
    return `${part("year")}-${part("month")}-${part("day")}`;
}
function sprintIsDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
function sprintAddDays(value, delta) {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    date.setUTCDate(date.getUTCDate() + delta);
    return date.toISOString().slice(0, 10);
}
function sprintDaysBetween(a, b) {
    const [ay, am, ad] = a.split("-").map(Number);
    const [by, bm, bd] = b.split("-").map(Number);
    return Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / 86400000);
}
function sprintMondayOf(value) {
    const [year, month, day] = value.split("-").map(Number);
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    return sprintAddDays(value, -((weekday + 6) % 7));
}
function sprintOptionalInteger(raw, label, min, max) {
    if (raw === null || raw === undefined || raw === "") return { ok: true, value: null };
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) return { ok: false, message: `${label}需为 ${min} 至 ${max} 的整数` };
    return { ok: true, value };
}
function sprintStreak(dates, today) {
    const set = new Set(dates);
    let cursor = set.has(today) ? today : sprintAddDays(today, -1);
    let current = 0;
    while (set.has(cursor)) { current++; cursor = sprintAddDays(cursor, -1); }
    let best = 0, run = 0, previous = null;
    for (const date of [...set].sort()) {
        run = previous && sprintAddDays(previous, 1) === date ? run + 1 : 1;
        if (run > best) best = run;
        previous = date;
    }
    return { current, best };
}

async function loadSprintState(userId) {
    const today = sprintToday();
    const [[settingRow]] = await db.query("SELECT exam_name, DATE_FORMAT(exam_date, '%Y-%m-%d') AS exam_date, target_score, target_school FROM sprint_settings WHERE user_id = ? LIMIT 1", [userId]);
    const settings = settingRow ? {
        exam_name: settingRow.exam_name || SPRINT_DEFAULT_SETTINGS.exam_name,
        exam_date: settingRow.exam_date || null,
        target_score: settingRow.target_score === null || settingRow.target_score === undefined ? null : Number(settingRow.target_score),
        target_school: settingRow.target_school || ""
    } : { ...SPRINT_DEFAULT_SETTINGS };
    const [checkins] = await db.query("SELECT DATE_FORMAT(check_date, '%Y-%m-%d') AS date, note, state_score, progress, study_minutes FROM sprint_checkins WHERE user_id = ? ORDER BY check_date ASC", [userId]);
    const [taskRows] = await db.query("SELECT id, title, subject, priority, DATE_FORMAT(due_date, '%Y-%m-%d') AS due_date, is_done, created_at, updated_at FROM sprint_tasks WHERE user_id = ?", [userId]);
    const priorityWeight = { high: 0, medium: 1, low: 2 };
    const tasks = taskRows.map(row => ({ ...row, is_done: Number(row.is_done) ? 1 : 0 })).sort((a, b) => {
        if (a.is_done !== b.is_done) return a.is_done - b.is_done;
        if (a.due_date && b.due_date && a.due_date !== b.due_date) return a.due_date < b.due_date ? -1 : 1;
        if (Boolean(a.due_date) !== Boolean(b.due_date)) return a.due_date ? -1 : 1;
        const weightDiff = (priorityWeight[a.priority] ?? 1) - (priorityWeight[b.priority] ?? 1);
        if (weightDiff) return weightDiff;
        return b.id - a.id;
    });
    const [notes] = await db.query("SELECT id, content, created_at, updated_at FROM sprint_notes WHERE user_id = ? ORDER BY id DESC", [userId]);
    const [goals] = await db.query("SELECT college_name, level, note FROM sprint_college_goals WHERE user_id = ? ORDER BY updated_at DESC", [userId]);
    const dates = checkins.map(row => row.date);
    const streak = sprintStreak(dates, today);
    const month = today.slice(0, 7);
    const tasksDone = tasks.filter(task => task.is_done).length;
    const stats = {
        total_checkins: dates.length,
        month_checkins: dates.filter(date => date.startsWith(month)).length,
        streak: streak.current,
        best_streak: streak.best,
        tasks_total: tasks.length,
        tasks_done: tasksDone,
        tasks_pending: tasks.length - tasksDone,
        tasks_today: tasks.filter(task => !task.is_done && task.due_date === today).length,
        tasks_overdue: tasks.filter(task => !task.is_done && task.due_date && task.due_date < today).length
    };
    const daysLeft = settings.exam_date ? sprintDaysBetween(settings.exam_date, today) : null;
    const [dayPlanRows] = await db.query("SELECT id, DATE_FORMAT(plan_date, '%Y-%m-%d') AS date, plan_type, checked_keys, updated_at FROM sprint_day_plans WHERE user_id = ? ORDER BY plan_date ASC, updated_at ASC", [userId]);
    const dayPlans = dayPlanRows.map(row => {
        let keys = [];
        try { const parsed = JSON.parse(row.checked_keys || "[]"); if (Array.isArray(parsed)) keys = parsed.filter(key => typeof key === "string"); } catch (_) { /* ignore malformed old value */ }
        return { id: row.id, date: row.date, plan_type: row.plan_type, checked_keys: keys, updated_at: row.updated_at };
    });
    const [weeklyReviews] = await db.query(
        `SELECT DATE_FORMAT(week_start, '%Y-%m-%d') AS week_start, plan_completed, chinese_score, math_score, english_score, professional_score,
                biggest_loss_type, wrongs_cleared, remaining_questions, next_week_1, next_week_2, next_week_3, updated_at
         FROM sprint_weekly_reviews WHERE user_id = ? ORDER BY week_start ASC`,
        [userId]
    );
    return { today, settings, stats, checkins, tasks, notes, goals, day_plans: dayPlans, weekly_reviews: weeklyReviews, days_left: daysLeft };
}

app.get("/api/sprint", requireLogin, async (req, res) => {
    try {
        const data = await loadSprintState(req.session.user.id);
        res.json({ success: true, data });
    } catch (error) {
        console.error("读取高考冲刺数据失败：", error);
        res.status(500).json({ success: false, message: "读取高考冲刺数据失败，请确认已执行 migrations/014_sprint_zone.sql、015_sprint_daily_metrics.sql 与 017_sprint_plans.sql" });
    }
});

app.put("/api/sprint/day-plan", requireLogin, async (req, res) => {
    try {
        const date = String(req.body.date || "");
        if (!sprintIsDate(date)) return res.status(400).json({ success: false, message: "日期格式无效" });
        if (date > sprintToday()) return res.status(400).json({ success: false, message: "只能记录今天或过去日期的每日安排" });
        const planType = String(req.body.plan_type || "");
        if (!SPRINT_PLAN_TYPES.includes(planType)) return res.status(400).json({ success: false, message: "每日安排类型无效" });
        if (!Array.isArray(req.body.checked_keys)) return res.status(400).json({ success: false, message: "已勾选项目格式无效" });
        if (req.body.checked_keys.length > 40) return res.status(400).json({ success: false, message: "已勾选项目数量过多" });
        const keys = [];
        for (const item of req.body.checked_keys) {
            if (typeof item !== "string") return res.status(400).json({ success: false, message: "已勾选项目格式无效" });
            const key = item.trim();
            if (!/^[a-z0-9_]{1,40}$/.test(key)) return res.status(400).json({ success: false, message: "已勾选项目名称无效" });
            if (!keys.includes(key)) keys.push(key);
        }
        await db.query(
            `INSERT INTO sprint_day_plans (user_id, plan_date, plan_type, checked_keys) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE checked_keys = VALUES(checked_keys), updated_at = CURRENT_TIMESTAMP`,
            [req.session.user.id, date, planType, JSON.stringify(keys)]
        );
        res.json({ success: true, message: "每日安排已保存", data: { date, plan_type: planType, checked_keys: keys } });
    } catch (error) {
        console.error("保存每日安排失败：", error);
        res.status(500).json({ success: false, message: "保存每日安排失败，请确认已执行 migrations/017_sprint_plans.sql" });
    }
});

app.put("/api/sprint/weekly-review", requireLogin, async (req, res) => {
    try {
        const rawWeekStart = String(req.body.week_start || "");
        if (!sprintIsDate(rawWeekStart)) return res.status(400).json({ success: false, message: "复盘周日期格式无效" });
        const weekStart = sprintMondayOf(rawWeekStart);
        const fields = [
            ["plan_completed", "计划完成数", 0, 36],
            ["chinese_score", "语文分数", 0, 150],
            ["math_score", "数学分数", 0, 120],
            ["english_score", "英语分数", 0, 100],
            ["professional_score", "专业分数", 0, 380],
            ["wrongs_cleared", "已清错题数", 0, 9999]
        ];
        const values = [];
        for (const [key, label, min, max] of fields) {
            const parsed = sprintOptionalInteger(req.body[key], label, min, max);
            if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.message });
            values.push(parsed.value);
        }
        const lossRaw = String(req.body.biggest_loss_type ?? "").trim().toUpperCase();
        if (lossRaw && !SPRINT_LOSS_TYPES.includes(lossRaw)) return res.status(400).json({ success: false, message: "最大失分类型需为 A、B 或 C" });
        const biggestLossType = lossRaw || null;
        const textFields = [
            ["remaining_questions", "需问老师的题号", 500],
            ["next_week_1", "下周第 1 件事", 300],
            ["next_week_2", "下周第 2 件事", 300],
            ["next_week_3", "下周第 3 件事", 300]
        ];
        const textValues = [];
        for (const [key, label, max] of textFields) {
            const value = String(req.body[key] ?? "").trim();
            if (value.length > max) return res.status(400).json({ success: false, message: `${label}不能超过 ${max} 个字符` });
            textValues.push(value || null);
        }
        const [planCompleted, chineseScore, mathScore, englishScore, professionalScore, wrongsCleared] = values;
        const [remainingQuestions, nextWeek1, nextWeek2, nextWeek3] = textValues;
        await db.query(
            `INSERT INTO sprint_weekly_reviews
                (user_id, week_start, plan_completed, chinese_score, math_score, english_score, professional_score, biggest_loss_type, wrongs_cleared, remaining_questions, next_week_1, next_week_2, next_week_3)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                plan_completed = VALUES(plan_completed), chinese_score = VALUES(chinese_score), math_score = VALUES(math_score),
                english_score = VALUES(english_score), professional_score = VALUES(professional_score), biggest_loss_type = VALUES(biggest_loss_type),
                wrongs_cleared = VALUES(wrongs_cleared), remaining_questions = VALUES(remaining_questions),
                next_week_1 = VALUES(next_week_1), next_week_2 = VALUES(next_week_2), next_week_3 = VALUES(next_week_3), updated_at = CURRENT_TIMESTAMP`,
            [req.session.user.id, weekStart, planCompleted, chineseScore, mathScore, englishScore, professionalScore, biggestLossType, wrongsCleared, remainingQuestions, nextWeek1, nextWeek2, nextWeek3]
        );
        res.json({ success: true, message: "每周复盘卡已保存", data: { week_start: weekStart } });
    } catch (error) {
        console.error("保存每周复盘卡失败：", error);
        res.status(500).json({ success: false, message: "保存每周复盘卡失败，请确认已执行 migrations/017_sprint_plans.sql" });
    }
});

app.delete("/api/sprint/weekly-review/:week_start", requireLogin, async (req, res) => {
    try {
        const rawWeekStart = String(req.params.week_start || "");
        if (!sprintIsDate(rawWeekStart)) return res.status(400).json({ success: false, message: "复盘周日期格式无效" });
        const weekStart = sprintMondayOf(rawWeekStart);
        await db.query("DELETE FROM sprint_weekly_reviews WHERE user_id = ? AND week_start = ?", [req.session.user.id, weekStart]);
        res.json({ success: true, message: "本周复盘卡已清空" });
    } catch (error) {
        console.error("清空每周复盘卡失败：", error);
        res.status(500).json({ success: false, message: "清空每周复盘卡失败，请确认已执行 migrations/017_sprint_plans.sql" });
    }
});

app.post("/api/sprint/checkins", requireLogin, async (req, res) => {
    try {
        const date = String(req.body.date || "");
        const today = sprintToday();
        if (!sprintIsDate(date) || date > today) return res.status(400).json({ success: false, message: "只能为今天或过去的日期打卡" });
        if (req.body.checked === false) {
            await db.query("DELETE FROM sprint_checkins WHERE user_id = ? AND check_date = ?", [req.session.user.id, date]);
            return res.json({ success: true, message: "已取消打卡" });
        }
        const body = req.body || {};
        const [existingRows] = await db.query("SELECT id, note, state_score, progress, study_minutes FROM sprint_checkins WHERE user_id = ? AND check_date = ? LIMIT 1", [req.session.user.id, date]);
        const existing = existingRows[0] || null;
        const has = (key) => Object.prototype.hasOwnProperty.call(body, key);
        const note = has("note") ? (String(body.note ?? "").trim().slice(0, 255) || null) : (existing ? existing.note : null);
        const readMetric = (key, label, min, max) => {
            if (!has(key)) return { ok: true, value: existing ? existing[key] : null };
            const raw = body[key];
            if (raw === null || raw === "" || raw === undefined) return { ok: true, value: null };
            const value = Number(raw);
            if (!Number.isInteger(value) || value < min || value > max) return { ok: false, message: `${label}需为 ${min} 至 ${max} 的整数` };
            return { ok: true, value };
        };
        const stateScore = readMetric("state_score", "状态评分", 1, 5);
        if (!stateScore.ok) return res.status(400).json({ success: false, message: stateScore.message });
        const progress = readMetric("progress", "今日进度", 0, 100);
        if (!progress.ok) return res.status(400).json({ success: false, message: progress.message });
        const studyMinutes = readMetric("study_minutes", "学习时长（分钟）", 0, 1440);
        if (!studyMinutes.ok) return res.status(400).json({ success: false, message: studyMinutes.message });
        await db.query(
            `INSERT INTO sprint_checkins (user_id, check_date, note, state_score, progress, study_minutes)
             VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE note = VALUES(note), state_score = VALUES(state_score), progress = VALUES(progress), study_minutes = VALUES(study_minutes), updated_at = CURRENT_TIMESTAMP`,
            [req.session.user.id, date, note, stateScore.value, progress.value, studyMinutes.value]
        );
        res.json({ success: true, message: existing ? "记录已保存" : "打卡成功" });
    } catch (error) {
        console.error("保存冲刺打卡失败：", error);
        res.status(500).json({ success: false, message: "保存打卡失败，请确认已执行 migrations/014_sprint_zone.sql 与 015_sprint_daily_metrics.sql" });
    }
});

app.post("/api/sprint/tasks", requireLogin, async (req, res) => {
    try {
        const title = String(req.body.title || "").trim();
        if (!title || title.length > 200) return res.status(400).json({ success: false, message: "任务标题需为 1 至 200 个字符" });
        const subject = SPRINT_SUBJECTS.includes(String(req.body.subject || "")) ? String(req.body.subject) : "其他";
        const priority = SPRINT_PRIORITIES.includes(String(req.body.priority || "")) ? String(req.body.priority) : "medium";
        const rawDue = req.body.due_date === "" || req.body.due_date === null || req.body.due_date === undefined ? null : String(req.body.due_date);
        if (rawDue !== null && !sprintIsDate(rawDue)) return res.status(400).json({ success: false, message: "截止日期格式无效" });
        const [result] = await db.query(
            "INSERT INTO sprint_tasks (user_id, title, subject, priority, due_date) VALUES (?, ?, ?, ?, ?)",
            [req.session.user.id, title, subject, priority, rawDue]
        );
        res.status(201).json({ success: true, data: { id: result.insertId }, message: "任务已添加" });
    } catch (error) {
        console.error("添加冲刺任务失败：", error);
        res.status(500).json({ success: false, message: "添加任务失败，请确认已执行 migrations/014_sprint_zone.sql" });
    }
});

app.put("/api/sprint/tasks/:id", requireLogin, async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id < 1) return res.status(400).json({ success: false, message: "任务编号无效" });
        const [existing] = await db.query("SELECT id FROM sprint_tasks WHERE id = ? AND user_id = ? LIMIT 1", [id, req.session.user.id]);
        if (!existing.length) return res.status(404).json({ success: false, message: "任务不存在" });
        const body = req.body || {};
        const sets = [], params = [];
        if (Object.prototype.hasOwnProperty.call(body, "title")) {
            const title = String(body.title || "").trim();
            if (!title || title.length > 200) return res.status(400).json({ success: false, message: "任务标题需为 1 至 200 个字符" });
            sets.push("title = ?"); params.push(title);
        }
        if (Object.prototype.hasOwnProperty.call(body, "subject")) {
            if (!SPRINT_SUBJECTS.includes(String(body.subject))) return res.status(400).json({ success: false, message: "任务科目无效" });
            sets.push("subject = ?"); params.push(String(body.subject));
        }
        if (Object.prototype.hasOwnProperty.call(body, "priority")) {
            if (!SPRINT_PRIORITIES.includes(String(body.priority))) return res.status(400).json({ success: false, message: "任务优先级无效" });
            sets.push("priority = ?"); params.push(String(body.priority));
        }
        if (Object.prototype.hasOwnProperty.call(body, "due_date")) {
            const rawDue = body.due_date === "" || body.due_date === null || body.due_date === undefined ? null : String(body.due_date);
            if (rawDue !== null && !sprintIsDate(rawDue)) return res.status(400).json({ success: false, message: "截止日期格式无效" });
            sets.push("due_date = ?"); params.push(rawDue);
        }
        if (Object.prototype.hasOwnProperty.call(body, "is_done")) {
            const done = Boolean(body.is_done);
            sets.push("is_done = ?"); params.push(done ? 1 : 0);
            sets.push(done ? "done_at = NOW()" : "done_at = NULL");
        }
        if (!sets.length) return res.status(400).json({ success: false, message: "没有可更新的内容" });
        await db.query(`UPDATE sprint_tasks SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`, [...params, id, req.session.user.id]);
        res.json({ success: true, message: "任务已更新" });
    } catch (error) {
        console.error("更新冲刺任务失败：", error);
        res.status(500).json({ success: false, message: "更新任务失败，请确认已执行 migrations/014_sprint_zone.sql" });
    }
});

app.delete("/api/sprint/tasks/:id", requireLogin, async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id < 1) return res.status(400).json({ success: false, message: "任务编号无效" });
        const [result] = await db.query("DELETE FROM sprint_tasks WHERE id = ? AND user_id = ?", [id, req.session.user.id]);
        if (!result.affectedRows) return res.status(404).json({ success: false, message: "任务不存在" });
        res.json({ success: true, message: "任务已删除" });
    } catch (error) {
        console.error("删除冲刺任务失败：", error);
        res.status(500).json({ success: false, message: "删除任务失败" });
    }
});

app.post("/api/sprint/notes", requireLogin, async (req, res) => {
    try {
        const content = String(req.body.content || "").trim();
        if (!content || content.length > 2000) return res.status(400).json({ success: false, message: "笔记内容需为 1 至 2000 个字符" });
        const [result] = await db.query("INSERT INTO sprint_notes (user_id, content) VALUES (?, ?)", [req.session.user.id, content]);
        res.status(201).json({ success: true, data: { id: result.insertId }, message: "笔记已保存" });
    } catch (error) {
        console.error("保存冲刺笔记失败：", error);
        res.status(500).json({ success: false, message: "保存笔记失败，请确认已执行 migrations/014_sprint_zone.sql" });
    }
});

app.delete("/api/sprint/notes/:id", requireLogin, async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id < 1) return res.status(400).json({ success: false, message: "笔记编号无效" });
        const [result] = await db.query("DELETE FROM sprint_notes WHERE id = ? AND user_id = ?", [id, req.session.user.id]);
        if (!result.affectedRows) return res.status(404).json({ success: false, message: "笔记不存在" });
        res.json({ success: true, message: "笔记已删除" });
    } catch (error) {
        console.error("删除冲刺笔记失败：", error);
        res.status(500).json({ success: false, message: "删除笔记失败" });
    }
});

app.put("/api/sprint/settings", requireLogin, async (req, res) => {
    try {
        const userId = req.session.user.id;
        const [rows] = await db.query("SELECT exam_name, DATE_FORMAT(exam_date, '%Y-%m-%d') AS exam_date, target_score, target_school FROM sprint_settings WHERE user_id = ? LIMIT 1", [userId]);
        const current = rows[0] ? { exam_name: rows[0].exam_name, exam_date: rows[0].exam_date || null, target_score: rows[0].target_score === null ? null : Number(rows[0].target_score), target_school: rows[0].target_school || "" } : { ...SPRINT_DEFAULT_SETTINGS };
        const body = req.body || {};
        const examName = body.exam_name !== undefined ? String(body.exam_name).trim() : current.exam_name;
        if (!examName || examName.length > 80) return res.status(400).json({ success: false, message: "考试名称需为 1 至 80 个字符" });
        const examDate = body.exam_date !== undefined ? (body.exam_date === null || body.exam_date === "" ? null : String(body.exam_date)) : current.exam_date;
        if (examDate !== null && !sprintIsDate(examDate)) return res.status(400).json({ success: false, message: "考试日期格式无效" });
        let targetScore = current.target_score;
        if (body.target_score !== undefined) {
            if (body.target_score === null || body.target_score === "") targetScore = null;
            else {
                const value = Number(body.target_score);
                if (!Number.isInteger(value) || value < 0 || value > 750) return res.status(400).json({ success: false, message: "目标分数需为 0 至 750 的整数" });
                targetScore = value;
            }
        }
        const targetSchool = body.target_school !== undefined ? String(body.target_school || "").trim() : current.target_school;
        if (targetSchool.length > 100) return res.status(400).json({ success: false, message: "目标院校不能超过 100 个字符" });
        await db.query(
            `INSERT INTO sprint_settings (user_id, exam_name, exam_date, target_score, target_school) VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE exam_name = VALUES(exam_name), exam_date = VALUES(exam_date), target_score = VALUES(target_score), target_school = VALUES(target_school)`,
            [userId, examName, examDate, targetScore, targetSchool || null]
        );
        res.json({ success: true, message: "考试目标已保存" });
    } catch (error) {
        console.error("保存冲刺设置失败：", error);
        res.status(500).json({ success: false, message: "保存设置失败，请确认已执行 migrations/014_sprint_zone.sql" });
    }
});

app.post("/api/sprint/colleges", requireLogin, async (req, res) => {
    try {
        const name = String(req.body.college_name || "").trim();
        const level = String(req.body.level || "target");
        if (!name || name.length > 120) return res.status(400).json({ success: false, message: "院校名称无效" });
        if (!SPRINT_GOAL_LEVELS.includes(level)) return res.status(400).json({ success: false, message: "择校梯度无效" });
        await db.query(
            "INSERT INTO sprint_college_goals (user_id, college_name, level) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE level = VALUES(level)",
            [req.session.user.id, name, level]
        );
        res.json({ success: true, message: "择校目标已保存" });
    } catch (error) {
        console.error("保存择校目标失败：", error);
        res.status(500).json({ success: false, message: "保存择校目标失败，请确认已执行 migrations/014_sprint_zone.sql" });
    }
});

app.delete("/api/sprint/colleges/:name", requireLogin, async (req, res) => {
    try {
        const name = String(req.params.name || "").trim();
        if (!name) return res.status(400).json({ success: false, message: "院校名称无效" });
        await db.query("DELETE FROM sprint_college_goals WHERE user_id = ? AND college_name = ?", [req.session.user.id, name]);
        res.json({ success: true, message: "已取消择校标记" });
    } catch (error) {
        console.error("删除择校目标失败：", error);
        res.status(500).json({ success: false, message: "取消择校标记失败" });
    }
});

// ====================
// 启动服务器
// ====================
// 默认只监听本机回环地址：公网访问统一走 nginx 反向代理，
// 避免 3000 端口被绕过 nginx 直接访问。需要局域网调试时可用 HOST 环境变量覆盖。
const HOST = process.env.HOST || "127.0.0.1";
app.listen(PORT, HOST, () => {
    console.log(
        `答题网站服务器已启动：http://${HOST}:${PORT}`
    );
});
