(() => {
    const $ = (id) => document.getElementById(id);
    const root = document.documentElement;
    const COLLEGES = Array.isArray(window.SPRINT_COLLEGES) ? window.SPRINT_COLLEGES : [];
    const PRIORITY_LABELS = { high: "高", medium: "中", low: "低" };
    const GOAL_LABELS = { target: "目标", reach: "冲", match: "稳", safety: "保" };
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

    const state = {
        today: "", settings: { exam_name: "", exam_date: "", target_score: null, target_school: "" },
        stats: {}, checkins: [], tasks: [], notes: [], goals: [], daysLeft: null,
        calendarMonth: "", selectedDate: "", taskFilter: "all", taskEditId: null,
        collegeLimit: 12, collegeFilters: { level: "", nature: "", category: "", search: "", onlyMarked: false }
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
    function weekdayMondayFirst(dateString) { const [year, month, day] = dateString.split("-").map(Number); return (new Date(year, month - 1, day).getDay() + 6) % 7; }
    function daysInMonth(year, month) { return new Date(year, month, 0).getDate(); }
    function dateDiff(a, b) { const [ay, am, ad] = a.split("-").map(Number); const [by, bm, bd] = b.split("-").map(Number); return Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / 86400000); }
    function prettyDate(dateString) { if (!dateString) return ""; const [year, month, day] = dateString.split("-").map(Number); return `${year}年${month}月${day}日`; }
    function formatStamp(value) { if (!value) return ""; const date = new Date(value); if (Number.isNaN(date.getTime())) return String(value); return date.toLocaleString("zh-CN", { hour12: false }); }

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
        state.daysLeft = data.days_left;
        if (!state.calendarMonth) state.calendarMonth = state.today.slice(0, 7);
        if (!state.selectedDate) state.selectedDate = state.today;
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
        renderCalendar();
        renderCheckinEditor(true);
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
                $("checkinFeedback").textContent = "";
                renderCalendar();
                renderCheckinEditor(true);
            });
            grid.appendChild(button);
        }
    }

    function renderCheckinEditor(syncNote = false) {
        const record = state.checkins.find((item) => item.date === state.selectedDate);
        const checked = Boolean(record);
        $("selectedDateLabel").textContent = `${prettyDate(state.selectedDate)}${state.selectedDate === state.today ? "（今天）" : ""} · ${checked ? "已打卡" : "未打卡"}`;
        if (syncNote) $("checkinNote").value = record ? (record.note || "") : "";
        const toggle = $("toggleCheckin");
        toggle.textContent = checked ? "取消打卡" : "打卡";
        toggle.className = "sprint-btn " + (checked ? "sprint-btn-ghost" : "sprint-btn-primary");
        toggle.disabled = state.selectedDate > state.today;
        $("saveCheckinNote").hidden = !checked;
    }

    $("prevMonth").addEventListener("click", () => { state.calendarMonth = addMonths(state.calendarMonth, -1); renderCalendar(); });
    $("nextMonth").addEventListener("click", () => { state.calendarMonth = addMonths(state.calendarMonth, 1); renderCalendar(); });

    $("toggleCheckin").addEventListener("click", async () => {
        const record = state.checkins.find((item) => item.date === state.selectedDate);
        const checked = !record;
        const button = $("toggleCheckin");
        button.disabled = true;
        try {
            const payload = await api("/api/sprint/checkins", { method: "POST", body: JSON.stringify({ date: state.selectedDate, checked, note: $("checkinNote").value.trim() }) });
            await load();
            $("checkinFeedback").textContent = payload.message || (checked ? "打卡成功" : "已取消打卡");
        } catch (error) {
            $("checkinFeedback").textContent = error.message;
        } finally {
            button.disabled = false;
        }
    });

    $("saveCheckinNote").addEventListener("click", async () => {
        const button = $("saveCheckinNote");
        button.disabled = true;
        try {
            const payload = await api("/api/sprint/checkins", { method: "POST", body: JSON.stringify({ date: state.selectedDate, checked: true, note: $("checkinNote").value.trim() }) });
            await load();
            $("checkinFeedback").textContent = payload.message || "备注已保存";
        } catch (error) {
            $("checkinFeedback").textContent = error.message;
        } finally {
            button.disabled = false;
        }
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
