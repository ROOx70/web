(() => {
    const $ = (id) => document.getElementById(id);
    const root = document.documentElement;
    const COLLEGES = Array.isArray(window.SPRINT_COLLEGES) ? window.SPRINT_COLLEGES : [];
    const PRIORITY_LABELS = { high: "高", medium: "中", low: "低" };
    const GOAL_LABELS = { target: "目标", reach: "冲", match: "稳", safety: "保" };
    const STATE_WORDS = { 1: "疲惫", 2: "低落", 3: "平稳", 4: "不错", 5: "满格" };
    const PHASES = [
        { start: "2026-12-21", end: "2027-01-03", name: "基线期（W1–W2）", desc: "测出漏洞，建立习惯" },
        { start: "2027-01-04", end: "2027-01-31", name: "地基期（W3–W6）", desc: "回到基础，逐章补洞" },
        { start: "2027-02-01", end: "2027-02-21", name: "强化期（W7–W9）", desc: "题型专项，错题二刷" },
        { start: "2027-02-22", end: "2027-03-07", name: "冲刺期（W10–W11）", desc: "整卷计时，抢回易得分" },
        { start: "2027-03-08", end: "2027-03-14", name: "考前周（W12）", desc: "保温、调作息、上场" }
    ];
    const TIPS = [
        "错题回炉：当天弄懂 → 次日遮住答案重做 → 周末再测，连续两次独立做对才算“毕业”。",
        "先双过线：文化素质和职业技能成绩都要达到相应科类、相应层次的最低控制分数线。",
        "语文先抓作文和古诗文：写作 60 分占 40%，古代诗文 34 分，都是最值得先拿的分。",
        "每天挑一小块内容，合上书独立完成，再对答案，把错的弄懂，第二天再做一遍。",
        "志愿不要空着保底：冲、稳、保三档都要有，能填的志愿尽量填满，但每个都要是真的愿意去。",
        "22:30 前睡觉：睡够，记忆和计算状态才稳；稳定作息本身就能减少失误。",
        "手机物理隔离：主课和限时练期间把手机放到另一个房间或交给家人。",
        "用输出结束每一块：不是“看了 2 小时”，而是“做完并订正了哪几题、错因是什么”。",
        "查招生章程至少看 8 项：院校代号、办学性质、学历层次、对应技能科类、计划与学费、校区、身体条件、录取规则。"
    ];

    const DAY_PLAN_TEMPLATES = {
        standard: {
            label: "标准日",
            intro: "周一至周六标准日：建议从 2026-12-21（周一）开始，每周 6 天、周日休息。前 7 天下午如果觉得满，可先按保底版；学校或老师已有安排时，优先按老师进度。",
            note: "表内纯学习时间约 7.5—8 小时，已含较长午休、运动、自由和 8.5 小时睡眠。能长期完成的标准日，比偶尔一天学 14 小时更有用。",
            items: [
                { key: "s01", time: "07:00—07:20", title: "起床、洗漱、喝水", detail: "拉开窗帘，简单拉伸；不在床上刷手机。" },
                { key: "s02", time: "07:20—07:50", title: "早读：语文 + 英语", detail: "语文 15 分钟背默古诗文；英语 15 分钟读背单词、短语和交际表达。要出声或动笔。" },
                { key: "s03", time: "07:50—08:30", title: "早餐、家务", detail: "吃完再回书桌；手机留在客厅或交给家人。" },
                { key: "s04", time: "08:30—10:00", title: "语文主课（90 分钟）", detail: "按当周主线走：基础 → 例题/阅读 → 独立练 → 订正。最后 10 分钟写“今天最难的一点”。" },
                { key: "s05", time: "10:00—10:20", title: "离开座位休息", detail: "喝水、看远处、走动；休息时不打开短视频。" },
                { key: "s06", time: "10:20—11:50", title: "数学主课（90 分钟）", detail: "先复习公式/例题，再做基础题；错题当场订正，标出错因 A/B/C。" },
                { key: "s07", time: "11:50—14:00", title: "午饭、散步、午睡", detail: "午睡 20—30 分钟即可；醒后洗脸、喝水再开始。" },
                { key: "s08", time: "14:00—15:00", title: "英语主课（60 分钟）", detail: "约 20 分钟词汇（新旧混合）+ 25 分钟阅读/题型训练 + 10 分钟整理错题和表达。" },
                { key: "s09", time: "15:00—15:20", title: "休息", detail: "起身活动，眼睛离开屏幕和书本。" },
                { key: "s10", time: "15:20—16:10", title: "专业课保温 / 弱项加练", detail: "周一、三、五做职业技能保温（理论或技能，按老师安排）；周二、四给当天最弱的一科补漏。" },
                { key: "s11", time: "16:10—16:30", title: "休息", detail: "喝水、整理桌面。" },
                { key: "s12", time: "16:30—17:30", title: "限时小练 + 错题回炉", detail: "做当天主课对应的 20—35 分钟小练；再重做昨天的错题。不会的标记，不死磕。" },
                { key: "s13", time: "17:30—19:00", title: "晚饭、运动、家务", detail: "快走、拉伸或跳绳 20—30 分钟；做一件家务，让大脑切换状态。" },
                { key: "s14", time: "19:00—20:15", title: "答疑 / 弱科机动", detail: "有网课、老师答疑就按约定上；没有就只攻当天最弱的一小专题。听完必须独立做题。" },
                { key: "s15", time: "20:15—20:30", title: "休息", detail: "不刷题、不刷短视频。" },
                { key: "s16", time: "20:30—21:00", title: "复盘 + 明日计划", detail: "合上答案，口述今天 3 个错误；记下明天最重要的 3 件事；收好桌面。" },
                { key: "s17", time: "21:00—22:20", title: "自由、洗澡、阅读", detail: "留给家人和兴趣；尽量少看屏幕，不做新题。" },
                { key: "s18", time: "22:20—22:30", title: "睡前准备", detail: "手机放远，第二天衣服、书本准备好。" },
                { key: "s19", time: "22:30", title: "睡觉", detail: "保证约 8.5 小时睡眠。睡够，记忆和计算状态才稳。" }
            ]
        },
        minimum: {
            label: "保底版",
            intro: "生病、没睡好、情绪低落、家里有事时，用保底版把节奏接上：不是放纵，而是不断线，第二天再回到标准日。",
            note: "保底版合计约 1 小时 45 分钟。能做就做；连续 3 天以上只能保底，或出现持续失眠、食欲明显变化、情绪难以恢复，请主动告诉家人和班主任，一起调整，而不是硬扛。",
            items: [
                { key: "m01", time: "09:00—09:30", title: "语文", detail: "默写/朗读一篇古诗文，或读 1 篇现代文并圈出关键句。" },
                { key: "m02", time: "09:45—10:25", title: "数学", detail: "做 8—10 道基础题；对答案，只订正最重要 3 道。" },
                { key: "m03", time: "10:40—11:05", title: "英语", detail: "复习 20 个词/短语，读 1 篇短文或做 5 道交际题。" },
                { key: "m04", time: "20:30—20:45", title: "复盘", detail: "写一句“今天完成了什么”，准备明天的第一本书。" }
            ]
        },
        saturday: {
            label: "周六检测",
            intro: "周六把上午第一段留给“检测”，其余时间用于批改、回炉和本周复盘；检测科目按第 03 章周表轮换。",
            note: "不要一周七天都在学新课，也不要用“刷了很多题”代替复盘。",
            items: [
                { key: "sat01", time: "早晨", title: "", detail: "07:30 前起床，07:40—08:00 轻读；08:30 开始检测。" },
                { key: "sat02", time: "上午", title: "", detail: "按当周指定科目和规定时长限时完成；中途不翻书、不看答案。" },
                { key: "sat03", time: "下午", title: "", detail: "批改 → 标注 A/B/C 错因 → 重做最关键的 3—5 题 → 填写周复盘卡。" },
                { key: "sat04", time: "晚上", title: "", detail: "自由休息，22:30 前睡；不因一次检测失利熬夜补做整本练习。" }
            ]
        },
        sunday: {
            label: "周日休息",
            intro: "周日不排新课、不排整套考试。休息不是奖励，是让大脑完成记忆整理的必要环节。",
            note: "如果某周确实落下很多，周日下午最多补 60 分钟“错题回炉”，不要把周日变回第七个学习日。",
            items: [
                { key: "sun01", time: "早晨", title: "", detail: "睡到自然醒，但尽量不晚于 08:30；吃一顿不赶时间的早餐。" },
                { key: "sun02", time: "上午", title: "", detail: "09:30—10:10 轻复盘：翻本周错题，合上答案口述思路；不学新章节。" },
                { key: "sun03", time: "下午", title: "", detail: "自由安排：运动、家务、朋友、兴趣，尽量到户外走走。" },
                { key: "sun04", time: "晚上", title: "", detail: "收好下周资料，确认周一第一科；22:30 前睡，迎接新一周。" }
            ]
        }
    };

    const state = {
        today: "", settings: { exam_name: "", exam_date: "", target_score: null, target_school: "" },
        stats: {}, checkins: [], tasks: [], notes: [], goals: [], daysLeft: null,
        calendarMonth: "", selectedDate: "", taskFilter: "all", taskEditId: null,
        collegeLimit: 12, collegeFilters: { level: "", nature: "", category: "", search: "", onlyMarked: false },
        growthRange: 14, editorScore: null, editorProgress: null,
        dayPlans: [], weeklyReviews: [], selectedPlanType: "", weekStart: ""
    };

    function setTheme(theme) {
        root.dataset.theme = theme;
        const button = $("themeToggle");
        if (button) { button.textContent = theme === "dark" ? "切换日间模式" : "切换夜间模式"; button.setAttribute("aria-pressed", String(theme === "dark")); }
        try { localStorage.setItem("quiz-theme", theme); } catch (_) { /* ignore */ }
    }
    $("themeToggle").addEventListener("click", () => setTheme(root.dataset.theme === "dark" ? "light" : "dark"));

    function announce(message, isError = false) {
        const el = $("sprintStatus");
        el.textContent = message;
        el.classList.toggle("is-error", Boolean(isError));
    }

    async function api(url, options = {}) {
        const response = await fetch(url, { ...options, headers: { "Content-Type": "application/json", ...(options.headers || {}) } });
        if (response.status === 401) { location.href = "/index.html"; throw new Error("请先登录"); }
        const text = await response.text();
        let payload;
        try { payload = JSON.parse(text); } catch (_) { throw new Error(`服务器返回了非 JSON 内容（HTTP ${response.status}）`); }
        if (!response.ok || !payload.success) throw new Error(payload.message || `请求失败（HTTP ${response.status}）`);
        return payload;
    }

    /* ---------- 日期工具 ---------- */
    const pad2 = (number) => String(number).padStart(2, "0");
    function localToday() { const date = new Date(); return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`; }
    function addMonths(month, delta) { const [year, mon] = month.split("-").map(Number); const date = new Date(year, mon - 1 + delta, 1); return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`; }
    function addDays(dateString, delta) { const [year, month, day] = dateString.split("-").map(Number); const date = new Date(year, month - 1, day); date.setDate(date.getDate() + delta); return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`; }
    function formatMonthDay(dateString) { return `${Number(dateString.slice(5, 7))}/${Number(dateString.slice(8, 10))}`; }
    function weekdayMondayFirst(dateString) { const [year, month, day] = dateString.split("-").map(Number); return (new Date(year, month - 1, day).getDay() + 6) % 7; }
    function daysInMonth(year, month) { return new Date(year, month, 0).getDate(); }
    function dateDiff(a, b) { const [ay, am, ad] = a.split("-").map(Number); const [by, bm, bd] = b.split("-").map(Number); return Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / 86400000); }
    function prettyDate(dateString) { if (!dateString) return ""; const [year, month, day] = dateString.split("-").map(Number); return `${year}年${month}月${day}日`; }
    function formatStamp(value) { if (!value) return ""; const date = new Date(value); if (Number.isNaN(date.getTime())) return String(value); return date.toLocaleString("zh-CN", { hour12: false }); }
    function weekdayLabel(dateString) { const [year, month, day] = dateString.split("-").map(Number); return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][new Date(year, month - 1, day).getDay()]; }
    function mondayOf(dateString) { return addDays(dateString, -weekdayMondayFirst(dateString)); }
    function defaultPlanTypeForDate(dateString) {
        const [year, month, day] = dateString.split("-").map(Number);
        const weekday = new Date(year, month - 1, day).getDay();
        return weekday === 6 ? "saturday" : weekday === 0 ? "sunday" : "standard";
    }
    function choosePlanTypeForDate(dateString) {
        const rows = state.dayPlans.filter((plan) => plan.date === dateString);
        if (rows.length) {
            rows.sort((a, b) => String(a.updated_at || "").localeCompare(String(b.updated_at || "")) || Number(a.id || 0) - Number(b.id || 0));
            state.selectedPlanType = rows[rows.length - 1].plan_type;
        } else {
            state.selectedPlanType = defaultPlanTypeForDate(dateString);
        }
        if (!DAY_PLAN_TEMPLATES[state.selectedPlanType]) state.selectedPlanType = "standard";
    }
    function formatWeekRange(weekStart) {
        const end = addDays(weekStart, 6);
        const [startYear, startMonth, startDay] = weekStart.split("-").map(Number);
        const [endYear, endMonth, endDay] = end.split("-").map(Number);
        const left = `${startYear}年${startMonth}月${startDay}日`;
        const right = startYear === endYear ? `${endMonth}月${endDay}日` : `${endYear}年${endMonth}月${endDay}日`;
        return `${left} — ${right}`;
    }
    function weekRoadmapLabel(weekStart) {
        const planStart = "2026-12-21";
        const weekOffset = Math.round(dateDiff(weekStart, planStart) / 7);
        if (weekOffset < 0) return `准备周 · 12 周路线从 2026年12月21日开始，还有 ${-weekOffset} 周`;
        if (weekOffset === 0) return "手册 12 周路线 · 第 1 周";
        if (weekOffset < 12) return `手册 12 周路线 · 第 ${weekOffset + 1} 周`;
        if (weekOffset === 12) return "第 13 周 · 冲刺路线结束，按学校安排保温";
        return "12 周路线之后 · 按学校安排保温";
    }

    function tag(text, extraClass = "") {
        const el = document.createElement("span");
        el.className = "tag" + (extraClass ? " " + extraClass : "");
        el.textContent = text;
        return el;
    }

    function applyState(data) {
        state.today = data.today || localToday();
        state.settings = data.settings || state.settings;
        state.stats = data.stats || {};
        state.checkins = data.checkins || [];
        state.tasks = data.tasks || [];
        state.notes = data.notes || [];
        state.goals = data.goals || [];
        state.dayPlans = data.day_plans || [];
        state.weeklyReviews = data.weekly_reviews || [];
        state.daysLeft = data.days_left;
        if (!state.calendarMonth) state.calendarMonth = state.today.slice(0, 7);
        if (!state.selectedDate) state.selectedDate = state.today;
        if (!state.selectedPlanType) choosePlanTypeForDate(state.selectedDate);
        if (!state.weekStart) state.weekStart = mondayOf(state.today);
    }

    async function load() {
        try {
            const payload = await api("/api/sprint");
            applyState(payload.data);
            renderAll();
        } catch (error) {
            announce(error.message, true);
        }
    }

    function renderAll() {
        renderHero();
        renderStats();
        renderGrowthChart();
        renderCalendar();
        renderCheckinEditor(true);
        renderDayPlan();
        renderWeeklyReview();
        renderTasks();
        renderNotes();
        renderColleges();
        renderTip();
    }

    /* ---------- 顶部与统计 ---------- */
    function renderHero() {
        const settings = state.settings;
        $("examNameLabel").textContent = settings.exam_name || "2027年重庆高职分类考试";
        const days = state.daysLeft;
        if (days === null || days === undefined) {
            $("countdownDays").textContent = "—";
            $("examDateLabel").textContent = "未设置考试日期";
        } else if (days > 0) {
            $("countdownDays").textContent = String(days);
            $("examDateLabel").textContent = `暂定 ${settings.exam_date}`;
        } else if (days === 0) {
            $("countdownDays").textContent = "0";
            $("examDateLabel").textContent = `今天就是 ${settings.exam_date}，稳住！`;
        } else {
            $("countdownDays").textContent = String(Math.abs(days));
            $("examDateLabel").textContent = `${settings.exam_date} 已过 ${Math.abs(days)} 天`;
        }
        const today = state.today;
        const phase = PHASES.find((item) => today >= item.start && today <= item.end);
        if (phase) $("phaseText").textContent = `手册十二周路线 · 当前阶段：${phase.name} · ${phase.desc}`;
        else if (today < PHASES[0].start) $("phaseText").textContent = `手册十二周计划还有 ${dateDiff(PHASES[0].start, today)} 天开始（12 月 21 日）：先把报名、资料和支持三项核对好。`;
        else $("phaseText").textContent = "手册十二周路线已结束：按学校通知保温、调整作息，准备好证件和文具。";
        const goalParts = [];
        if (settings.target_score !== null && settings.target_score !== undefined && settings.target_score !== "") goalParts.push(`目标分数 ${settings.target_score} 分`);
        if (settings.target_school) goalParts.push(`目标院校 ${settings.target_school}`);
        $("goalLine").textContent = goalParts.length ? goalParts.join(" · ") : "还没有设置目标分数和目标院校，点击「调整考试日期 / 目标」补充。";
    }

    function renderStats() {
        const stats = state.stats || {};
        $("statStreak").textContent = stats.streak ?? 0;
        $("statTotal").textContent = stats.total_checkins ?? 0;
        $("statPending").textContent = stats.tasks_pending ?? 0;
        const total = Number(stats.tasks_total) || 0;
        $("statRate").textContent = total ? `${Math.round((Number(stats.tasks_done) || 0) / total * 100)}%` : "—";
        $("bestStreakText").textContent = `最长连续 ${stats.best_streak || 0} 天 · 本月打卡 ${stats.month_checkins || 0} 天`;
    }

    /* ---------- 状态与进度曲线 ---------- */
    function growthRangeDates() {
        const today = state.today;
        if (state.growthRange !== "all") {
            const days = Number(state.growthRange) || 14;
            return Array.from({ length: days }, (_, index) => addDays(today, index - (days - 1)));
        }
        const loggedDates = state.checkins.filter((item) =>
            (item.state_score !== null && item.state_score !== undefined) ||
            (item.progress !== null && item.progress !== undefined) ||
            (item.study_minutes !== null && item.study_minutes !== undefined)
        ).map((item) => item.date);
        let start = loggedDates.length ? loggedDates.reduce((a, b) => (a < b ? a : b)) : addDays(today, -13);
        const earliestAllowed = addDays(today, -365);
        if (start < earliestAllowed) start = earliestAllowed;
        if (start > today) start = today;
        const dates = [];
        for (let date = start; date <= today; date = addDays(date, 1)) dates.push(date);
        return dates.length ? dates : [today];
    }

    function renderGrowthChart() {
        const wrap = $("growthChartWrap");
        const svg = $("growthChart");
        const tooltip = $("growthTooltip");
        const width = Math.max(320, Math.round(wrap.clientWidth || 700));
        const compact = width < 600;
        const height = compact ? 240 : 280;
        svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
        svg.setAttribute("width", String(width));
        svg.setAttribute("height", String(height));
        svg.replaceChildren();
        tooltip.hidden = true;
        svg.onpointerleave = null;
        svg.onkeydown = null;
        svg.onfocus = null;
        svg.onblur = null;

        const dates = growthRangeDates();
        const checkinsByDate = new Map(state.checkins.map((item) => [item.date, item]));
        const hasMetric = (value) => value !== null && value !== undefined;
        const statePoints = [], progressPoints = [];
        dates.forEach((date, index) => {
            const record = checkinsByDate.get(date);
            if (!record) return;
            if (hasMetric(record.state_score)) statePoints.push({ index, date, raw: Number(record.state_score), value: (Number(record.state_score) - 1) * 25 });
            if (hasMetric(record.progress)) progressPoints.push({ index, date, raw: Number(record.progress), value: Number(record.progress) });
        });

        const recentDates = new Set(Array.from({ length: 7 }, (_, index) => addDays(state.today, index - 6)));
        const recent = state.checkins.filter((item) => recentDates.has(item.date));
        const recentStates = recent.filter((item) => hasMetric(item.state_score)).map((item) => Number(item.state_score));
        const recentProgress = recent.filter((item) => hasMetric(item.progress)).map((item) => Number(item.progress));
        const recentHasMinutes = recent.some((item) => hasMetric(item.study_minutes));
        const recentMinutes = recent.reduce((sum, item) => sum + (Number(item.study_minutes) || 0), 0);
        const loggedDays = state.checkins.filter((item) => hasMetric(item.state_score) || hasMetric(item.progress) || hasMetric(item.study_minutes)).length;
        $("growthAvgState").textContent = recentStates.length ? `${(recentStates.reduce((a, b) => a + b, 0) / recentStates.length).toFixed(1)} / 5` : "—";
        $("growthAvgProgress").textContent = recentProgress.length ? `${Math.round(recentProgress.reduce((a, b) => a + b, 0) / recentProgress.length)}%` : "—";
        $("growthWeekMinutes").textContent = recentHasMinutes ? `${recentMinutes} 分钟` : "—";
        $("growthLoggedDays").textContent = `${loggedDays} 天`;

        // 可访问的数据明细表：除了图表悬浮提示，也能以文本方式查看明细。
        const tableWrap = $("growthTableWrap");
        tableWrap.replaceChildren();
        const tableRows = dates.map((date) => ({ date, record: checkinsByDate.get(date) })).filter((row) => row.record).reverse();
        if (tableRows.length) {
            const table = document.createElement("table");
            table.className = "growth-table";
            const thead = document.createElement("thead"), headRow = document.createElement("tr");
            ["日期", "状态", "进度", "学习时长", "备注"].forEach((label) => {
                const th = document.createElement("th"); th.textContent = label; headRow.appendChild(th);
            });
            thead.appendChild(headRow); table.appendChild(thead);
            const tbody = document.createElement("tbody");
            tableRows.forEach(({ date, record }) => {
                const tr = document.createElement("tr");
                const dateCell = document.createElement("td");
                dateCell.textContent = date === state.today ? `${date}（今天）` : date;
                const stateCell = document.createElement("td");
                stateCell.textContent = hasMetric(record.state_score) ? `${record.state_score} · ${STATE_WORDS[Number(record.state_score)] || ""}` : "—";
                const progressCell = document.createElement("td");
                progressCell.textContent = hasMetric(record.progress) ? `${record.progress}%` : "—";
                const minutesCell = document.createElement("td");
                minutesCell.textContent = hasMetric(record.study_minutes) ? `${record.study_minutes} 分钟` : "—";
                const noteCell = document.createElement("td");
                noteCell.className = "is-note"; noteCell.textContent = record.note || "—";
                tr.append(dateCell, stateCell, progressCell, minutesCell, noteCell);
                tbody.appendChild(tr);
            });
            table.appendChild(tbody); tableWrap.appendChild(table);
        } else {
            const empty = document.createElement("p");
            empty.className = "growth-table-empty"; empty.textContent = "该时间范围内暂无打卡记录。";
            tableWrap.appendChild(empty);
        }

        const hasData = statePoints.length > 0 || progressPoints.length > 0;
        $("growthEmpty").hidden = hasData;
        svg.style.opacity = hasData ? "1" : "0.45";
        svg.setAttribute("aria-label", hasData
            ? `状态与进度折线图，统计范围${state.growthRange === "all" ? "全部" : state.growthRange + "天"}，状态记录 ${statePoints.length} 天，进度记录 ${progressPoints.length} 天。`
            : "状态与进度折线图：暂无记录");

        const NS = "http://www.w3.org/2000/svg";
        const el = (tag, attrs = {}, text = null) => {
            const node = document.createElementNS(NS, tag);
            Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
            if (text !== null) node.textContent = text;
            return node;
        };
        const margin = { top: 16, right: 14, bottom: 30, left: compact ? 32 : 40 };
        const plotTop = margin.top, plotBottom = height - margin.bottom;
        const plotWidth = width - margin.left - margin.right, plotHeight = plotBottom - plotTop;
        const x = (index) => dates.length === 1 ? margin.left + plotWidth / 2 : margin.left + (index / (dates.length - 1)) * plotWidth;
        const y = (value) => plotTop + (1 - Math.max(0, Math.min(100, value)) / 100) * plotHeight;

        const defs = el("defs");
        const gradient = el("linearGradient", { id: "growthProgressFill", x1: "0", y1: "0", x2: "0", y2: "1" });
        gradient.append(el("stop", { offset: "0%", class: "growth-grad-start" }), el("stop", { offset: "100%", class: "growth-grad-end" }));
        defs.appendChild(gradient); svg.appendChild(defs);

        [0, 25, 50, 75, 100].forEach((tick) => {
            const gy = y(tick);
            svg.appendChild(el("line", { x1: margin.left, x2: width - margin.right, y1: gy, y2: gy, class: "growth-grid" }));
            svg.appendChild(el("text", { x: margin.left - 8, y: gy + 4, "text-anchor": "end", class: "growth-axis-label" }, String(tick)));
        });
        const maxTicks = compact ? 4 : 7;
        const tickIndices = new Set();
        if (dates.length <= maxTicks) {
            for (let index = 0; index < dates.length; index++) tickIndices.add(index);
        } else {
            for (let tick = 0; tick < maxTicks; tick++) tickIndices.add(Math.round(tick * (dates.length - 1) / (maxTicks - 1)));
        }
        tickIndices.forEach((index) => {
            const anchor = index === 0 ? "start" : index === dates.length - 1 ? "end" : "middle";
            svg.appendChild(el("text", { x: x(index), y: height - 8, "text-anchor": anchor, class: "growth-axis-label" }, dates[index] === state.today ? "今天" : formatMonthDay(dates[index])));
        });
        const todayIndex = dates.indexOf(state.today);
        if (todayIndex >= 0) svg.appendChild(el("line", { x1: x(todayIndex), x2: x(todayIndex), y1: plotTop, y2: plotBottom, class: "growth-today-line" }));

        if (progressPoints.length >= 2) {
            const first = progressPoints[0], last = progressPoints[progressPoints.length - 1];
            const d = `M ${x(first.index).toFixed(1)} ${plotBottom.toFixed(1)} ` +
                progressPoints.map((point) => `L ${x(point.index).toFixed(1)} ${y(point.value).toFixed(1)}`).join(" ") +
                ` L ${x(last.index).toFixed(1)} ${plotBottom.toFixed(1)} Z`;
            svg.appendChild(el("path", { d, class: "growth-area-progress" }));
        }
        const addSeries = (points, kind) => {
            if (points.length >= 2) {
                svg.appendChild(el("path", {
                    d: points.map((point, i) => `${i === 0 ? "M" : "L"} ${x(point.index).toFixed(1)} ${y(point.value).toFixed(1)}`).join(" "),
                    class: `growth-line ${kind}`
                }));
            }
            points.forEach((point) => svg.appendChild(el("circle", {
                cx: x(point.index).toFixed(1), cy: y(point.value).toFixed(1),
                r: point.date === state.today ? "4.8" : "3.6", class: `growth-point ${kind}`
            })));
        };
        addSeries(statePoints, "is-state");
        addSeries(progressPoints, "is-progress");

        if (!hasData) { svg.removeAttribute("tabindex"); return; }
        svg.setAttribute("tabindex", "0");

        const hover = el("g", { visibility: "hidden" });
        const hoverLine = el("line", { y1: plotTop, y2: plotBottom, class: "growth-hover-line" });
        const hoverState = el("circle", { r: "6", class: "growth-hover-point is-state" });
        const hoverProgress = el("circle", { r: "6", class: "growth-hover-point is-progress" });
        hover.append(hoverLine, hoverState, hoverProgress);
        svg.appendChild(hover);
        const overlay = el("rect", { x: margin.left, y: plotTop, width: plotWidth, height: plotHeight, class: "growth-hit-area" });
        svg.appendChild(overlay);

        let hoverIndex = null;
        const pointAt = (points, index) => points.find((point) => point.index === index);
        const showHover = (index, pointerEvent = null) => {
            hoverIndex = Math.max(0, Math.min(dates.length - 1, index));
            const date = dates[hoverIndex];
            const record = checkinsByDate.get(date);
            const statePoint = pointAt(statePoints, hoverIndex);
            const progressPoint = pointAt(progressPoints, hoverIndex);
            const cx = x(hoverIndex);
            hover.setAttribute("visibility", "visible");
            hoverLine.setAttribute("x1", cx); hoverLine.setAttribute("x2", cx);
            [[hoverState, statePoint], [hoverProgress, progressPoint]].forEach(([circle, point]) => {
                if (point) { circle.setAttribute("visibility", "visible"); circle.setAttribute("cx", cx); circle.setAttribute("cy", y(point.value)); }
                else circle.setAttribute("visibility", "hidden");
            });
            tooltip.replaceChildren();
            const title = document.createElement("strong");
            title.textContent = `${prettyDate(date)}${date === state.today ? "（今天）" : ""}`;
            tooltip.appendChild(title);
            const addRow = (text, muted = false) => {
                const row = document.createElement("span");
                row.className = "growth-tooltip-row" + (muted ? " is-muted" : "");
                row.textContent = text; tooltip.appendChild(row);
            };
            if (record) {
                addRow(hasMetric(record.state_score) ? `状态：${record.state_score} / 5 · ${STATE_WORDS[Number(record.state_score)] || ""}` : "状态：未记录", !hasMetric(record.state_score));
                addRow(hasMetric(record.progress) ? `进度：${record.progress}%` : "进度：未记录", !hasMetric(record.progress));
                addRow(hasMetric(record.study_minutes) ? `学习：${record.study_minutes} 分钟` : "学习：未记录", !hasMetric(record.study_minutes));
                if (record.note) {
                    const note = document.createElement("span");
                    note.className = "growth-tooltip-note"; note.textContent = record.note; tooltip.appendChild(note);
                }
            } else addRow("这一天没有打卡记录", true);
            tooltip.hidden = false;
            const wrapRect = wrap.getBoundingClientRect();
            const svgRect = svg.getBoundingClientRect();
            const px = svgRect.left - wrapRect.left + cx * (svgRect.width / width);
            const tooltipWidth = tooltip.offsetWidth;
            let left = px + 14;
            if (left + tooltipWidth > wrap.clientWidth - 4) left = px - tooltipWidth - 14;
            if (left < 4) left = 4;
            tooltip.style.left = `${left}px`;
            tooltip.style.top = pointerEvent
                ? `${Math.max(6, Math.min(wrap.clientHeight - tooltip.offsetHeight - 4, pointerEvent.clientY - wrapRect.top - tooltip.offsetHeight - 12))}px`
                : "8px";
        };
        const hideHover = () => { hover.setAttribute("visibility", "hidden"); tooltip.hidden = true; hoverIndex = null; };
        svg.onpointerleave = hideHover;
        svg.onfocus = () => { if (hoverIndex === null) showHover(dates.length - 1); };
        svg.onblur = hideHover;
        svg.onkeydown = (event) => {
            if (!["ArrowLeft", "ArrowRight", "Escape"].includes(event.key)) return;
            event.preventDefault();
            if (event.key === "Escape") { hideHover(); return; }
            if (hoverIndex === null) hoverIndex = event.key === "ArrowLeft" ? dates.length - 1 : 0;
            else hoverIndex += event.key === "ArrowLeft" ? -1 : 1;
            hoverIndex = Math.max(0, Math.min(dates.length - 1, hoverIndex));
            showHover(hoverIndex);
        };
        const handlePointer = (event) => {
            const svgRect = svg.getBoundingClientRect();
            const localX = ((event.clientX - svgRect.left) / svgRect.width) * width;
            const index = Math.round(((localX - margin.left) / plotWidth) * (dates.length - 1));
            showHover(index, event);
        };
        overlay.addEventListener("pointermove", handlePointer);
        overlay.addEventListener("pointerdown", handlePointer);
    }

    /* ---------- 日历打卡 ---------- */
    function renderCalendar() {
        const month = state.calendarMonth;
        const [year, mon] = month.split("-").map(Number);
        $("calendarMonth").textContent = `${year}年${mon}月`;
        const grid = $("calendarGrid");
        grid.replaceChildren();
        const checked = new Set(state.checkins.map((item) => item.date));
        const firstWeekday = weekdayMondayFirst(`${month}-01`);
        const totalDays = daysInMonth(year, mon);
        for (let index = 0; index < firstWeekday; index++) {
            const blank = document.createElement("span");
            blank.className = "calendar-blank";
            blank.setAttribute("aria-hidden", "true");
            grid.appendChild(blank);
        }
        for (let day = 1; day <= totalDays; day++) {
            const date = `${month}-${pad2(day)}`;
            const button = document.createElement("button");
            button.type = "button";
            button.className = "calendar-day";
            button.dataset.date = date;
            button.textContent = String(day);
            const isChecked = checked.has(date);
            if (isChecked) button.classList.add("is-checked");
            if (date === state.today) button.classList.add("is-today");
            if (date === state.selectedDate) button.classList.add("is-selected");
            const future = date > state.today;
            if (future) { button.disabled = true; button.setAttribute("aria-disabled", "true"); }
            button.setAttribute("aria-pressed", String(isChecked));
            button.setAttribute("aria-label", `${prettyDate(date)}${date === state.today ? "，今天" : ""}${isChecked ? "，已打卡" : "，未打卡"}${future ? "，未来日期不可打卡" : ""}`);
            if (!future) button.addEventListener("click", () => {
                state.selectedDate = date;
                state.calendarMonth = date.slice(0, 7);
                choosePlanTypeForDate(date);
                $("checkinFeedback").textContent = "";
                renderCalendar();
                renderCheckinEditor(true);
                renderDayPlan();
            });
            grid.appendChild(button);
        }
    }

    function renderCheckinEditor(syncNote = false) {
        const record = state.checkins.find((item) => item.date === state.selectedDate);
        const checked = Boolean(record);
        const hasMetric = (value) => value !== null && value !== undefined;
        $("selectedDateLabel").textContent = `${prettyDate(state.selectedDate)}${state.selectedDate === state.today ? "（今天）" : ""} · ${checked ? "已打卡" : "未打卡"}`;
        if (syncNote) $("checkinNote").value = record ? (record.note || "") : "";
        state.editorScore = record && hasMetric(record.state_score) ? Number(record.state_score) : null;
        state.editorProgress = record && hasMetric(record.progress) ? Number(record.progress) : null;
        document.querySelectorAll("#statePicker .state-option").forEach((option) => {
            const selected = Number(option.dataset.score) === state.editorScore;
            option.classList.toggle("is-selected", selected);
            option.setAttribute("aria-pressed", String(selected));
        });
        $("dailyProgress").value = state.editorProgress === null ? 0 : state.editorProgress;
        $("dailyProgressValue").textContent = state.editorProgress === null ? "未设置" : `${state.editorProgress}%`;
        $("studyMinutes").value = record && hasMetric(record.study_minutes) ? String(record.study_minutes) : "";
        const toggle = $("toggleCheckin");
        toggle.textContent = checked ? "保存记录" : "打卡并记录";
        toggle.disabled = state.selectedDate > state.today;
        $("cancelCheckin").hidden = !checked;
        $("cancelCheckin").disabled = state.selectedDate > state.today;
    }

    $("prevMonth").addEventListener("click", () => { state.calendarMonth = addMonths(state.calendarMonth, -1); renderCalendar(); });
    $("nextMonth").addEventListener("click", () => { state.calendarMonth = addMonths(state.calendarMonth, 1); renderCalendar(); });

    document.querySelectorAll("#statePicker .state-option").forEach((option) => {
        option.addEventListener("click", () => {
            const score = Number(option.dataset.score);
            state.editorScore = state.editorScore === score ? null : score;
            document.querySelectorAll("#statePicker .state-option").forEach((item) => {
                const selected = Number(item.dataset.score) === state.editorScore;
                item.classList.toggle("is-selected", selected);
                item.setAttribute("aria-pressed", String(selected));
            });
        });
    });
    $("dailyProgress").addEventListener("input", () => {
        state.editorProgress = Number($("dailyProgress").value);
        $("dailyProgressValue").textContent = `${state.editorProgress}%`;
    });

    $("toggleCheckin").addEventListener("click", async () => {
        const studyRaw = $("studyMinutes").value.trim();
        let studyMinutes = null;
        if (studyRaw !== "") {
            const value = Number(studyRaw);
            if (!Number.isInteger(value) || value < 0 || value > 1440) {
                $("checkinFeedback").textContent = "学习时长需为 0 至 1440 的整数分钟";
                $("studyMinutes").focus();
                return;
            }
            studyMinutes = value;
        }
        const button = $("toggleCheckin");
        const existing = state.checkins.find((item) => item.date === state.selectedDate);
        button.disabled = true;
        try {
            const payload = await api("/api/sprint/checkins", { method: "POST", body: JSON.stringify({
                date: state.selectedDate, checked: true, note: $("checkinNote").value.trim(),
                state_score: state.editorScore, progress: state.editorProgress, study_minutes: studyMinutes
            }) });
            await load();
            $("checkinFeedback").textContent = payload.message || (existing ? "记录已保存" : "打卡成功");
        } catch (error) {
            $("checkinFeedback").textContent = error.message;
        } finally {
            button.disabled = state.selectedDate > state.today;
        }
    });

    $("cancelCheckin").addEventListener("click", async () => {
        if (!confirm("取消这一天的打卡？当天的状态、进度、学习时长和备注也会一起删除。")) return;
        const button = $("cancelCheckin");
        button.disabled = true;
        try {
            const payload = await api("/api/sprint/checkins", { method: "POST", body: JSON.stringify({ date: state.selectedDate, checked: false }) });
            await load();
            $("checkinFeedback").textContent = payload.message || "已取消打卡";
        } catch (error) {
            $("checkinFeedback").textContent = error.message;
        } finally {
            button.disabled = false;
        }
    });

    document.querySelectorAll(".range-switch [data-range]").forEach((button) => {
        button.addEventListener("click", () => {
            const raw = button.dataset.range;
            state.growthRange = raw === "all" ? "all" : Number(raw);
            document.querySelectorAll(".range-switch [data-range]").forEach((item) => {
                const active = item === button;
                item.classList.toggle("is-active", active);
                item.setAttribute("aria-pressed", String(active));
            });
            renderGrowthChart();
        });
    });
    let growthResizeTimer = null;
    window.addEventListener("resize", () => {
        clearTimeout(growthResizeTimer);
        growthResizeTimer = setTimeout(() => renderGrowthChart(), 150);
    });

    /* ---------- 任务清单 ---------- */
    function resetTaskForm() {
        $("taskForm").reset();
        state.taskEditId = null;
        $("taskEditId").value = "";
        $("taskSubmitBtn").textContent = "添加任务";
        $("taskCancelBtn").hidden = true;
        $("taskError").textContent = "";
    }

    function startEditTask(task) {
        state.taskEditId = task.id;
        $("taskEditId").value = String(task.id);
        $("taskTitleInput").value = task.title;
        $("taskSubject").value = task.subject;
        $("taskPriority").value = task.priority;
        $("taskDueDate").value = task.due_date || "";
        $("taskSubmitBtn").textContent = "保存修改";
        $("taskCancelBtn").hidden = false;
        $("taskError").textContent = "";
        $("taskTitleInput").focus();
        $("taskForm").scrollIntoView({ behavior: "smooth", block: "center" });
    }

    function renderTasks() {
        const today = state.today;
        const tasks = state.tasks;
        const total = tasks.length;
        const done = tasks.filter((task) => task.is_done).length;
        $("taskProgressText").textContent = total ? `已完成 ${done}/${total}` : "暂无任务";
        const filtered = tasks.filter((task) => {
            if (state.taskFilter === "pending") return !task.is_done;
            if (state.taskFilter === "done") return Boolean(task.is_done);
            if (state.taskFilter === "today") return !task.is_done && task.due_date === today;
            if (state.taskFilter === "overdue") return !task.is_done && task.due_date && task.due_date < today;
            return true;
        });
        const list = $("taskList");
        list.replaceChildren();
        const empty = $("taskEmpty");
        if (!filtered.length) {
            empty.hidden = false;
            empty.textContent = total ? "这个筛选条件下暂无任务。" : "还没有任务，先添加一个今天要完成的小目标吧。";
        } else empty.hidden = true;

        filtered.forEach((task) => {
            const item = document.createElement("li");
            item.className = "task-item" + (task.is_done ? " is-done" : "");
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.id = `task-done-${task.id}`;
            checkbox.checked = Boolean(task.is_done);
            checkbox.setAttribute("aria-label", task.is_done ? `把“${task.title}”标记为未完成` : `完成“${task.title}”`);
            checkbox.addEventListener("change", async () => {
                checkbox.disabled = true;
                try {
                    await api(`/api/sprint/tasks/${task.id}`, { method: "PUT", body: JSON.stringify({ is_done: checkbox.checked }) });
                    await load();
                } catch (error) {
                    checkbox.checked = !checkbox.checked;
                    checkbox.disabled = false;
                    $("taskError").textContent = error.message;
                }
            });
            const body = document.createElement("div");
            body.className = "task-body";
            const title = document.createElement("label");
            title.className = "task-title";
            title.htmlFor = checkbox.id;
            title.textContent = task.title;
            const meta = document.createElement("p");
            meta.className = "task-meta";
            meta.append(tag(task.subject, "tag-subject"));
            meta.append(tag(`优先级 ${PRIORITY_LABELS[task.priority] || task.priority}`, `tag-${task.priority}`));
            if (task.due_date) {
                let dueClass = "";
                if (!task.is_done && task.due_date < today) dueClass = "tag-due-overdue";
                else if (!task.is_done && task.due_date === today) dueClass = "tag-due-today";
                const suffix = !task.is_done && task.due_date < today ? "（已逾期）" : !task.is_done && task.due_date === today ? "（今天）" : "";
                meta.append(tag(`截止 ${task.due_date}${suffix}`, dueClass));
            }
            body.append(title, meta);

            const actions = document.createElement("div");
            actions.className = "task-actions";
            const edit = document.createElement("button");
            edit.type = "button"; edit.className = "sprint-btn sprint-btn-ghost sprint-btn-small"; edit.textContent = "编辑";
            edit.addEventListener("click", () => startEditTask(task));
            const remove = document.createElement("button");
            remove.type = "button"; remove.className = "sprint-btn sprint-btn-danger sprint-btn-small"; remove.textContent = "删除";
            remove.addEventListener("click", async () => {
                if (!confirm(`删除任务“${task.title}”？`)) return;
                try {
                    await api(`/api/sprint/tasks/${task.id}`, { method: "DELETE" });
                    if (state.taskEditId === task.id) resetTaskForm();
                    await load();
                } catch (error) { $("taskError").textContent = error.message; }
            });
            actions.append(edit, remove);
            item.append(checkbox, body, actions);
            list.appendChild(item);
        });
    }

    $("taskForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const title = $("taskTitleInput").value.trim();
        if (!title) { $("taskError").textContent = "请填写任务标题。"; return; }
        const body = {
            title,
            subject: $("taskSubject").value,
            priority: $("taskPriority").value,
            due_date: $("taskDueDate").value || null
        };
        const button = $("taskSubmitBtn");
        button.disabled = true;
        try {
            if (state.taskEditId) await api(`/api/sprint/tasks/${state.taskEditId}`, { method: "PUT", body: JSON.stringify(body) });
            else await api("/api/sprint/tasks", { method: "POST", body: JSON.stringify(body) });
            resetTaskForm();
            await load();
        } catch (error) {
            $("taskError").textContent = error.message;
        } finally { button.disabled = false; }
    });
    $("taskCancelBtn").addEventListener("click", resetTaskForm);
    document.querySelectorAll(".task-filters [data-filter]").forEach((button) => {
        button.addEventListener("click", () => {
            state.taskFilter = button.dataset.filter;
            document.querySelectorAll(".task-filters [data-filter]").forEach((item) => item.classList.toggle("is-active", item === button));
            renderTasks();
        });
    });

    /* ---------- 备考随记 ---------- */
    function renderNotes() {
        const list = $("noteList");
        list.replaceChildren();
        $("noteEmpty").hidden = state.notes.length > 0;
        state.notes.forEach((note) => {
            const item = document.createElement("li");
            item.className = "note-item";
            const body = document.createElement("div");
            body.className = "note-item-body";
            const text = document.createElement("p");
            text.textContent = note.content;
            const small = document.createElement("small");
            small.textContent = formatStamp(note.created_at);
            body.append(text, small);
            const remove = document.createElement("button");
            remove.type = "button"; remove.className = "sprint-btn sprint-btn-danger sprint-btn-small"; remove.textContent = "删除";
            remove.addEventListener("click", async () => {
                if (!confirm("删除这条笔记？")) return;
                try { await api(`/api/sprint/notes/${note.id}`, { method: "DELETE" }); await load(); }
                catch (error) { announce(error.message, true); }
            });
            item.append(body, remove);
            list.appendChild(item);
        });
    }
    $("noteForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const content = $("noteInput").value.trim();
        if (!content) return;
        try {
            await api("/api/sprint/notes", { method: "POST", body: JSON.stringify({ content }) });
            $("noteInput").value = "";
            await load();
            announce("笔记已保存");
        } catch (error) { announce(error.message, true); }
    });

    /* ---------- 择校参考 ---------- */
    function initCollegeFilters() {
        const categories = new Set();
        COLLEGES.forEach((college) => {
            college.undergradCategories.forEach((item) => categories.add(item));
            college.collegeCategories.forEach((item) => categories.add(item));
        });
        const select = $("collegeCategory");
        [...categories].sort((a, b) => a.localeCompare(b, "zh-CN")).forEach((category) => {
            const option = document.createElement("option");
            option.value = category; option.textContent = category;
            select.appendChild(option);
        });
    }

    function filteredColleges() {
        const filters = state.collegeFilters;
        const goalNames = new Set(state.goals.map((item) => item.college_name));
        return COLLEGES.filter((college) => {
            if (filters.level && !college.levels.includes(filters.level)) return false;
            if (filters.nature === "公办" && !college.nature.includes("公办")) return false;
            if (filters.nature === "民办" && !college.nature.includes("民办")) return false;
            if (filters.nature === "新疆兵团" && college.nature !== "新疆兵团") return false;
            if (filters.category) {
                const categories = filters.level === "本科" ? college.undergradCategories : filters.level === "专科" ? college.collegeCategories : [...college.undergradCategories, ...college.collegeCategories];
                if (!categories.includes(filters.category)) return false;
            }
            if (filters.search && !college.name.includes(filters.search)) return false;
            if (filters.onlyMarked && !goalNames.has(college.name)) return false;
            return true;
        });
    }

    function renderColleges() {
        const goalBy = new Map(state.goals.map((item) => [item.college_name, item.level]));
        const goalsHost = $("collegeGoals");
        goalsHost.replaceChildren();
        state.goals.forEach((goal) => {
            const chip = document.createElement("span");
            chip.className = "college-goal-chip";
            chip.textContent = `${GOAL_LABELS[goal.level] || goal.level} · ${goal.college_name}`;
            goalsHost.appendChild(chip);
        });
        $("collegeMarkedCount").textContent = `已标记 ${state.goals.length} 所`;
        const colleges = filteredColleges();
        const list = $("collegeList");
        list.replaceChildren();
        const limit = state.collegeLimit;
        colleges.slice(0, limit).forEach((college) => {
            const item = document.createElement("article");
            item.className = "college-item" + (goalBy.has(college.name) ? " is-goal" : "");
            const main = document.createElement("div");
            main.className = "college-main";
            const top = document.createElement("div");
            top.className = "college-top";
            const name = document.createElement("strong");
            name.textContent = college.name;
            const badge = document.createElement("span");
            badge.className = "college-badge " + (college.nature.includes("公办") ? "is-public" : college.nature.includes("民办") ? "is-private" : "is-outside");
            badge.textContent = college.nature;
            top.append(name, badge);
            const meta = document.createElement("p");
            meta.className = "college-meta";
            const parts = [];
            if (college.code) parts.push(`2026代号 ${college.code}`);
            parts.push(`可报层次参考：${college.levels.join(" / ")}`);
            if (college.undergradCategories.length) parts.push(`2026本科录取科类：${college.undergradCategories.join("、")}`);
            if (college.collegeCategories.length) parts.push(`2026专科招生科类：${college.collegeCategories.join("、")}`);
            meta.textContent = parts.join(" · ");
            main.append(top, meta);
            const select = document.createElement("select");
            select.className = "college-goal-select";
            select.setAttribute("aria-label", `${college.name} 的择校梯度`);
            [["", "未标记"], ["target", "目标"], ["reach", "冲"], ["match", "稳"], ["safety", "保"]].forEach(([value, label]) => {
                const option = document.createElement("option");
                option.value = value; option.textContent = label;
                select.appendChild(option);
            });
            select.value = goalBy.get(college.name) || "";
            select.addEventListener("change", async () => {
                try {
                    if (select.value) await api("/api/sprint/colleges", { method: "POST", body: JSON.stringify({ college_name: college.name, level: select.value }) });
                    else await api(`/api/sprint/colleges/${encodeURIComponent(college.name)}`, { method: "DELETE" });
                    await load();
                } catch (error) { announce(error.message, true); }
            });
            item.append(main, select);
            list.appendChild(item);
        });
        if (!colleges.length) {
            const empty = document.createElement("p");
            empty.className = "empty-state";
            empty.textContent = "没有符合筛选条件的院校，试试放宽条件。";
            list.appendChild(empty);
        }
        $("collegeCount").textContent = `显示 ${Math.min(limit, colleges.length)} / ${colleges.length} 所（共 ${COLLEGES.length} 所，2026 参考）`;
        $("toggleCollegeMore").hidden = colleges.length <= limit;
    }

    function readCollegeFilters() {
        state.collegeFilters = {
            level: $("collegeLevel").value,
            nature: $("collegeNature").value,
            category: $("collegeCategory").value,
            search: $("collegeSearch").value.trim(),
            onlyMarked: $("collegeOnlyMarked").checked
        };
        state.collegeLimit = 12;
        renderColleges();
    }
    ["collegeLevel", "collegeNature", "collegeCategory", "collegeOnlyMarked"].forEach((id) => $(id).addEventListener("change", readCollegeFilters));
    $("collegeSearch").addEventListener("input", readCollegeFilters);
    $("toggleCollegeMore").addEventListener("click", () => { state.collegeLimit += 12; renderColleges(); });

    const COLLEGE_PANEL_KEY = "quiz-sprint-college-open";
    function setCollegePanel(open, persist = true) {
        $("collegePanel").hidden = !open;
        $("collegeToggleBtn").setAttribute("aria-expanded", String(open));
        $("collegeToggleLabel").textContent = open ? "收起" : "展开";
        $("collegeCard").classList.toggle("is-collapsed", !open);
        if (persist) {
            try { localStorage.setItem(COLLEGE_PANEL_KEY, open ? "1" : "0"); } catch (_) { /* ignore */ }
        }
    }
    $("collegeToggleBtn").addEventListener("click", () => setCollegePanel($("collegePanel").hidden));

    /* ---------- 每日安排 ---------- */
    function updateDayPlanProgress(total, done) {
        $("dayPlanProgressText").textContent = `已完成 ${done} / ${total} 项`;
    }

    function renderDayPlan() {
        if (!state.selectedDate) return;
        if (!state.selectedPlanType) choosePlanTypeForDate(state.selectedDate);
        const template = DAY_PLAN_TEMPLATES[state.selectedPlanType] || DAY_PLAN_TEMPLATES.standard;
        const feedback = $("dayPlanFeedback");
        feedback.textContent = "";
        feedback.classList.remove("is-error");
        $("dayPlanDateLabel").textContent = `${prettyDate(state.selectedDate)}（${state.selectedDate === state.today ? "今天 · " : ""}${weekdayLabel(state.selectedDate)}）`;
        $("nextPlanDay").disabled = state.selectedDate >= state.today;
        $("todayPlanBtn").disabled = state.selectedDate === state.today;
        document.querySelectorAll("#dayPlanTabs [data-plan]").forEach((button) => {
            const active = button.dataset.plan === state.selectedPlanType;
            button.classList.toggle("is-active", active);
            button.setAttribute("aria-pressed", String(active));
        });
        $("dayPlanIntro").textContent = template.intro;
        $("dayPlanNote").textContent = template.note;
        const row = state.dayPlans.find((plan) => plan.date === state.selectedDate && plan.plan_type === state.selectedPlanType);
        const checked = new Set(row ? row.checked_keys : []);
        const list = $("dayPlanList");
        list.replaceChildren();
        let done = 0;
        for (const item of template.items) {
            const isDone = checked.has(item.key);
            if (isDone) done++;
            const itemElement = document.createElement("li");
            itemElement.className = "dayplan-item" + (isDone ? " is-done" : "");
            const input = document.createElement("input");
            input.type = "checkbox";
            input.id = `dayPlan_${item.key}`;
            input.value = item.key;
            input.checked = isDone;
            const label = document.createElement("label");
            label.htmlFor = input.id;
            label.className = "dayplan-label";
            const time = document.createElement("span");
            time.className = "dayplan-time";
            time.textContent = item.time;
            const main = document.createElement("span");
            main.className = "dayplan-main";
            if (item.title) {
                const title = document.createElement("strong");
                title.className = "dayplan-title";
                title.textContent = item.title;
                main.appendChild(title);
            }
            const detail = document.createElement("span");
            detail.className = "dayplan-detail";
            detail.textContent = item.detail;
            main.appendChild(detail);
            label.append(time, main);
            input.addEventListener("change", async () => {
                itemElement.classList.toggle("is-done", input.checked);
                const keys = [...list.querySelectorAll('input[type="checkbox"]:checked')].map((box) => box.value);
                updateDayPlanProgress(template.items.length, keys.length);
                list.querySelectorAll('input[type="checkbox"]').forEach((box) => { box.disabled = true; });
                feedback.classList.remove("is-error");
                feedback.textContent = "正在保存…";
                try {
                    await api("/api/sprint/day-plan", { method: "PUT", body: JSON.stringify({ date: state.selectedDate, plan_type: state.selectedPlanType, checked_keys: keys }) });
                    await load();
                    $("dayPlanFeedback").textContent = "已保存";
                } catch (error) {
                    input.checked = !input.checked;
                    itemElement.classList.toggle("is-done", input.checked);
                    list.querySelectorAll('input[type="checkbox"]').forEach((box) => { box.disabled = false; });
                    feedback.textContent = error.message;
                    feedback.classList.add("is-error");
                }
            });
            itemElement.append(input, label);
            list.appendChild(itemElement);
        }
        updateDayPlanProgress(template.items.length, done);
    }

    function shiftPlanDay(delta) {
        const next = addDays(state.selectedDate, delta);
        if (next > state.today) return;
        state.selectedDate = next;
        state.calendarMonth = next.slice(0, 7);
        choosePlanTypeForDate(next);
        $("checkinFeedback").textContent = "";
        renderCalendar();
        renderCheckinEditor(true);
        renderDayPlan();
    }

    $("prevPlanDay").addEventListener("click", () => shiftPlanDay(-1));
    $("nextPlanDay").addEventListener("click", () => shiftPlanDay(1));
    $("todayPlanBtn").addEventListener("click", () => {
        state.selectedDate = state.today;
        state.calendarMonth = state.today.slice(0, 7);
        choosePlanTypeForDate(state.today);
        $("checkinFeedback").textContent = "";
        renderCalendar();
        renderCheckinEditor(true);
        renderDayPlan();
    });
    document.querySelectorAll("#dayPlanTabs [data-plan]").forEach((button) => {
        button.addEventListener("click", async () => {
            const type = button.dataset.plan;
            if (!DAY_PLAN_TEMPLATES[type] || state.selectedPlanType === type) return;
            state.selectedPlanType = type;
            const row = state.dayPlans.find((plan) => plan.date === state.selectedDate && plan.plan_type === type);
            renderDayPlan();
            const feedback = $("dayPlanFeedback");
            feedback.textContent = "正在切换安排…";
            try {
                await api("/api/sprint/day-plan", { method: "PUT", body: JSON.stringify({ date: state.selectedDate, plan_type: type, checked_keys: row ? row.checked_keys : [] }) });
                await load();
                $("dayPlanFeedback").textContent = `已切换到${DAY_PLAN_TEMPLATES[type].label}`;
            } catch (error) {
                feedback.textContent = error.message;
                feedback.classList.add("is-error");
            }
        });
    });

    /* ---------- 每周复盘卡 ---------- */
    function updateWeekCompletionPreview() {
        const raw = $("weekPlanCompleted").value.trim();
        let text = "—";
        let width = 0;
        if (raw !== "") {
            const value = Number(raw);
            if (Number.isInteger(value) && value >= 0 && value <= 36) {
                width = Math.round((value / 36) * 100);
                text = `完成率约 ${width}%`;
            } else {
                text = "请输入 0–36";
            }
        }
        $("weekCompletionRate").textContent = text;
        $("weekCompletionBar").style.width = `${width}%`;
    }

    function renderWeeklyReview() {
        const thisWeek = mondayOf(state.today);
        if (!state.weekStart) state.weekStart = thisWeek;
        const record = state.weeklyReviews.find((review) => review.week_start === state.weekStart) || null;
        $("weekRangeLabel").textContent = formatWeekRange(state.weekStart);
        $("weekMeta").textContent = weekRoadmapLabel(state.weekStart);
        $("prevWeek").disabled = false;
        $("nextWeek").disabled = state.weekStart >= thisWeek;
        $("currentWeekBtn").disabled = state.weekStart === thisWeek;
        const setValue = (id, value) => { $(id).value = value === null || value === undefined ? "" : String(value); };
        setValue("weekPlanCompleted", record && record.plan_completed);
        setValue("weekChineseScore", record && record.chinese_score);
        setValue("weekMathScore", record && record.math_score);
        setValue("weekEnglishScore", record && record.english_score);
        setValue("weekProfessionalScore", record && record.professional_score);
        setValue("weekWrongsCleared", record && record.wrongs_cleared);
        setValue("weekRemainingQuestions", record && record.remaining_questions);
        setValue("weekGoal1", record && record.next_week_1);
        setValue("weekGoal2", record && record.next_week_2);
        setValue("weekGoal3", record && record.next_week_3);
        document.querySelectorAll('input[name="weekLossType"]').forEach((input) => {
            input.checked = Boolean(record && record.biggest_loss_type === input.value);
        });
        $("weeklyReviewError").textContent = "";
        $("weeklyReviewStatus").textContent = "";
        $("weeklyReviewSavedAt").textContent = record && record.updated_at ? `上次保存：${formatStamp(record.updated_at)}` : "本周还没有保存复盘卡";
        updateWeekCompletionPreview();
    }

    $("prevWeek").addEventListener("click", () => { state.weekStart = addDays(state.weekStart, -7); renderWeeklyReview(); });
    $("nextWeek").addEventListener("click", () => { if (state.weekStart < mondayOf(state.today)) { state.weekStart = addDays(state.weekStart, 7); renderWeeklyReview(); } });
    $("currentWeekBtn").addEventListener("click", () => { state.weekStart = mondayOf(state.today); renderWeeklyReview(); });
    $("weekPlanCompleted").addEventListener("input", updateWeekCompletionPreview);

    function readWeekNumber(id, label, min, max) {
        const raw = $(id).value.trim();
        if (raw === "") return null;
        const value = Number(raw);
        if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${label}需为 ${min} 至 ${max} 的整数`);
        return value;
    }

    $("weeklyReviewForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        $("weeklyReviewError").textContent = "";
        let body;
        try {
            const selectedLoss = document.querySelector('input[name="weekLossType"]:checked');
            body = {
                week_start: state.weekStart,
                plan_completed: readWeekNumber("weekPlanCompleted", "计划完成数", 0, 36),
                chinese_score: readWeekNumber("weekChineseScore", "语文分数", 0, 150),
                math_score: readWeekNumber("weekMathScore", "数学分数", 0, 120),
                english_score: readWeekNumber("weekEnglishScore", "英语分数", 0, 100),
                professional_score: readWeekNumber("weekProfessionalScore", "专业分数", 0, 380),
                biggest_loss_type: selectedLoss ? selectedLoss.value : null,
                wrongs_cleared: readWeekNumber("weekWrongsCleared", "已清错题数", 0, 9999),
                remaining_questions: $("weekRemainingQuestions").value.trim(),
                next_week_1: $("weekGoal1").value.trim(),
                next_week_2: $("weekGoal2").value.trim(),
                next_week_3: $("weekGoal3").value.trim()
            };
        } catch (error) {
            $("weeklyReviewError").textContent = error.message;
            return;
        }
        const submit = $("saveWeeklyReview");
        submit.disabled = true;
        submit.textContent = "保存中…";
        try {
            const payload = await api("/api/sprint/weekly-review", { method: "PUT", body: JSON.stringify(body) });
            await load();
            $("weeklyReviewStatus").textContent = payload.message || "每周复盘卡已保存";
        } catch (error) {
            $("weeklyReviewError").textContent = error.message;
        } finally {
            submit.disabled = false;
            submit.textContent = "保存本周复盘卡";
        }
    });

    $("clearWeeklyReview").addEventListener("click", async () => {
        if (!window.confirm("确定清空这周的复盘卡吗？此操作不能撤销。")) return;
        $("weeklyReviewError").textContent = "";
        try {
            await api(`/api/sprint/weekly-review/${encodeURIComponent(state.weekStart)}`, { method: "DELETE" });
            await load();
            $("weeklyReviewStatus").textContent = "本周复盘卡已清空";
        } catch (error) {
            $("weeklyReviewError").textContent = error.message;
        }
    });

    /* ---------- 设置弹窗 ---------- */
    $("openSettingsBtn").addEventListener("click", () => {
        const settings = state.settings;
        $("settingsError").textContent = "";
        $("settingExamName").value = settings.exam_name || "";
        $("settingExamDate").value = settings.exam_date || "";
        $("settingTargetScore").value = settings.target_score === null || settings.target_score === undefined ? "" : settings.target_score;
        $("settingTargetSchool").value = settings.target_school || "";
        $("settingsDialog").showModal();
        $("settingExamName").focus();
    });
    $("closeSettingsDialog").addEventListener("click", () => $("settingsDialog").close());
    $("cancelSettingsEdit").addEventListener("click", () => $("settingsDialog").close());
    $("settingsDialog").addEventListener("click", (event) => { if (event.target === $("settingsDialog")) $("settingsDialog").close(); });
    $("settingsForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        $("settingsError").textContent = "";
        const scoreRaw = $("settingTargetScore").value.trim();
        const body = {
            exam_name: $("settingExamName").value.trim(),
            exam_date: $("settingExamDate").value || null,
            target_score: scoreRaw === "" ? null : Number(scoreRaw),
            target_school: $("settingTargetSchool").value.trim()
        };
        try {
            const payload = await api("/api/sprint/settings", { method: "PUT", body: JSON.stringify(body) });
            $("settingsDialog").close();
            await load();
            announce(payload.message || "考试目标已保存");
        } catch (error) { $("settingsError").textContent = error.message; }
    });

    /* ---------- 今日提醒 & 冲刺题库入口 ---------- */
    function renderTip() {
        const dayIndex = Math.floor(Date.parse(state.today + "T00:00:00Z") / 86400000);
        $("todayTip").textContent = "手册提醒：" + TIPS[Math.abs(dayIndex) % TIPS.length];
    }

    async function loadSprintSubject() {
        try {
            const response = await fetch("/api/subjects");
            if (!response.ok) return;
            const payload = await response.json();
            if (!payload.success) return;
            const subject = (payload.data || []).find((item) => String(item.name || "").includes("高职分类考试"));
            if (!subject) return;
            let count = 0;
            try {
                const topicsResponse = await fetch(`/api/topics?subject_id=${encodeURIComponent(subject.id)}`);
                if (topicsResponse.ok) {
                    const topicsPayload = await topicsResponse.json();
                    if (topicsPayload.success) count = (topicsPayload.data || []).reduce((sum, topic) => sum + Number(topic.question_count || 0), 0);
                }
            } catch (_) { /* 题数拿不到时仍显示入口 */ }
            $("sprintSubjectLink").href = `/topics.html?subject_id=${encodeURIComponent(subject.id)}`;
            $("sprintSubjectText").textContent = `${subject.name}${count ? ` · ${count} 道题` : ""}，开始练习`;
        } catch (_) { /* ignore */ }
    }

    async function init() {
        $("collegeSubtitle").textContent = `${COLLEGES.length} 所院校 · 2026 年录取参考`;
        let collegeOpen = false;
        try { collegeOpen = localStorage.getItem(COLLEGE_PANEL_KEY) === "1"; } catch (_) { /* ignore */ }
        setCollegePanel(collegeOpen, false);
        initCollegeFilters();
        renderCalendar();
        renderTip();
        await load();
        await loadSprintSubject();
    }
    init();
})();
