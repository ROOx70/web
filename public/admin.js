(() => {
    const $ = (id) => document.getElementById(id);
    const root = document.documentElement;
    const state = {
        subjects: [],
        topics: [],
        selectedQuestionIds: new Set(),
        selectedQuizQuestions: new Set(),
        currentPage: 1,
        totalQuestions: 0,
        perPage: 25,
        manageSubjectId: "",
        comboSounds: [],
        pickerQuestions: [],
        pickerLoadedFor: "",
        pickerTruncated: false,
        quizSettingsLoadedFor: ""
    };

    /* ---------- 基础 ---------- */
    function setTheme(theme) {
        root.dataset.theme = theme;
        const button = $("themeToggle");
        if (button) button.textContent = theme === "dark" ? "切换日间模式" : "切换夜间模式";
        try { localStorage.setItem("quiz-theme", theme); } catch (_) { /* ignore */ }
    }
    $("themeToggle").addEventListener("click", () => setTheme(root.dataset.theme === "dark" ? "light" : "dark"));

    function announce(message) {
        const el = $("notice");
        if (el) el.textContent = message;
    }

    async function api(url, options = {}) {
        const response = await fetch(url, {
            ...options,
            headers: { "Content-Type": "application/json", ...(options.headers || {}) }
        });
        const text = await response.text();
        let payload;
        try { payload = JSON.parse(text); }
        catch (_) {
            if (response.status === 404) throw new Error(`后端接口不存在（HTTP 404）：${url}`);
            throw new Error(`服务器返回了非 JSON 内容（HTTP ${response.status}），请检查 Node 服务`);
        }
        if (!response.ok || !payload.success) throw new Error(payload.message || `请求失败（HTTP ${response.status}）`);
        return payload;
    }

    function button(text, className, onClick) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = className;
        el.textContent = text;
        if (onClick) el.addEventListener("click", onClick);
        return el;
    }

    function tag(text, extraClass) {
        const el = document.createElement("span");
        el.className = "tag" + (extraClass ? " " + extraClass : "");
        el.textContent = text;
        return el;
    }

    function fillSelect(select, items, placeholder) {
        const current = select.value;
        select.replaceChildren();
        if (placeholder !== undefined) {
            const option = document.createElement("option");
            option.value = "";
            option.textContent = placeholder;
            select.appendChild(option);
        }
        items.forEach((item) => {
            const option = document.createElement("option");
            option.value = String(item.id);
            option.textContent = item.name;
            select.appendChild(option);
        });
        if ([...select.options].some((option) => option.value === current)) select.value = current;
    }

    /* ---------- 视图切换 ---------- */
    const views = [...document.querySelectorAll(".admin-view")];
    const tabs = [...document.querySelectorAll(".admin-nav-item")];

    function showView(name) {
        if (!views.some((view) => view.dataset.view === name)) name = "questions";
        views.forEach((view) => { view.hidden = view.dataset.view !== name; });
        tabs.forEach((tab) => {
            const active = tab.dataset.view === name;
            tab.classList.toggle("is-active", active);
            tab.setAttribute("aria-selected", String(active));
        });
        if (name === "settings") {
            const subjectId = $("quizSubject").value;
            if (!subjectId) {
                $("quizSettingsForm").hidden = true;
                $("quizSettingsEmpty").hidden = false;
            } else if (state.quizSettingsLoadedFor !== String(subjectId)) {
                loadQuizSettings().catch((error) => announce(error.message));
            }
        }
        if (location.hash.slice(1) !== name) history.replaceState(null, "", "#" + name);
    }
    tabs.forEach((tab) => tab.addEventListener("click", () => showView(tab.dataset.view)));
    window.addEventListener("hashchange", () => showView(location.hash.slice(1)));

    /* ---------- 科目 ---------- */
    async function loadSubjects() {
        const payload = await api("/api/admin/subjects");
        state.subjects = payload.data || [];
        renderSubjects();
        const total = state.subjects.reduce((sum, subject) => sum + Number(subject.question_count || 0), 0);
        $("navQuestionCount").textContent = total ? String(total) : "";
        document.dispatchEvent(new CustomEvent("quiz-subjects-updated"));
    }

    function renderSubjects() {
        const data = state.subjects;
        fillSelect($("subjectFilter"), data, "全部科目");
        fillSelect($("questionSubject"), data);
        fillSelect($("bulkSubject"), data, "选择目标科目");
        fillSelect($("quizSubject"), data, "请选择科目");
        fillSelect($("manageSubject"), data, "请选择科目");
        $("subjectCount").textContent = data.length ? `共 ${data.length} 个科目` : "";

        const list = $("subjectList");
        list.replaceChildren();
        if (!data.length) {
            const empty = document.createElement("p");
            empty.className = "empty-state";
            empty.textContent = "还没有科目。先创建一个科目，再给它添加目录和题目。";
            list.appendChild(empty);
            return;
        }
        data.forEach((subject) => {
            const row = document.createElement("div");
            row.className = "list-row";
            const main = document.createElement("div");
            main.className = "list-row-main";
            const name = document.createElement("strong");
            name.textContent = subject.name;
            const meta = document.createElement("p");
            meta.textContent = `${subject.question_count} 道题${subject.description ? " · " + subject.description : ""}`;
            main.append(name, meta);

            const actions = document.createElement("div");
            actions.className = "list-row-actions";
            actions.append(
                button("管理目录", "admin-secondary", () => {
                    $("manageSubject").value = String(subject.id);
                    state.manageSubjectId = String(subject.id);
                    clearTopicForm();
                    loadTopicsForManagement(subject.id).catch((error) => announce(error.message));
                }),
                button("编辑", "admin-secondary", () => openSubjectDialog(subject)),
                button("删除", "admin-danger", async () => {
                    if (!confirm(`删除科目“${subject.name}”？含有题目的科目不能删除。`)) return;
                    try {
                        await api(`/api/admin/subjects/${subject.id}`, { method: "DELETE" });
                        if (String(state.manageSubjectId) === String(subject.id)) {
                            state.manageSubjectId = "";
                            $("manageSubject").value = "";
                            await loadTopicsForManagement("");
                        }
                        await loadSubjects();
                        await loadTopicFilter($("subjectFilter").value);
                        await loadQuestions();
                        await loadQuizSettings();
                        announce("科目已删除");
                    } catch (error) { announce(error.message); }
                })
            );
            row.append(main, actions);
            list.appendChild(row);
        });
    }

    function openSubjectDialog(subject) {
        $("subjectForm").reset();
        $("subjectName").value = subject ? subject.name : "";
        $("subjectDescription").value = subject ? (subject.description || "") : "";
        $("subjectDialogTitle").textContent = subject ? "编辑科目" : "新增科目";
        $("subjectDialog").dataset.editId = subject ? String(subject.id) : "";
        $("subjectDialog").showModal();
        $("subjectName").focus();
    }

    $("openSubjectDialog").addEventListener("click", () => openSubjectDialog(null));
    $("closeSubjectDialog").addEventListener("click", () => $("subjectDialog").close());
    $("cancelSubjectEdit").addEventListener("click", () => $("subjectDialog").close());
    $("subjectDialog").addEventListener("click", (event) => {
        if (event.target === $("subjectDialog")) $("subjectDialog").close();
    });
    $("subjectForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const id = $("subjectDialog").dataset.editId || "";
        const body = {
            name: $("subjectName").value.trim(),
            description: $("subjectDescription").value.trim()
        };
        try {
            await api(id ? `/api/admin/subjects/${id}` : "/api/admin/subjects", {
                method: id ? "PUT" : "POST",
                body: JSON.stringify(body)
            });
            $("subjectDialog").close();
            await loadSubjects();
            await loadQuestions();
            announce(id ? "科目已更新" : "科目已添加");
        } catch (error) { announce(error.message); }
    });

    /* ---------- 目录 ---------- */
    function clearTopicForm() {
        $("topicForm").reset();
        $("topicId").value = "";
        $("topicSortOrder").value = "0";
        $("saveTopic").textContent = "添加目录";
        $("cancelTopicEdit").hidden = true;
    }

    async function loadTopicsForManagement(subjectId) {
        state.manageSubjectId = subjectId ? String(subjectId) : "";
        const list = $("topicList");
        const empty = $("topicEmpty");
        list.replaceChildren();
        if (!subjectId) {
            state.topics = [];
            empty.hidden = false;
            empty.textContent = "选择科目后查看和管理它的目录。";
            return;
        }
        const payload = await api(`/api/admin/topics?subject_id=${encodeURIComponent(subjectId)}`);
        state.topics = payload.data || [];
        empty.hidden = state.topics.length > 0;
        if (!state.topics.length) empty.textContent = "这个科目还没有目录，可以在上方添加。";
        state.topics.forEach((topic) => {
            const row = document.createElement("div");
            row.className = "list-row";
            const main = document.createElement("div");
            main.className = "list-row-main";
            const name = document.createElement("strong");
            name.textContent = topic.name;
            const meta = document.createElement("p");
            meta.textContent = `${topic.question_count} 道题 · 排序 ${topic.sort_order}${topic.description ? " · " + topic.description : ""}`;
            main.append(name, meta);
            const actions = document.createElement("div");
            actions.className = "list-row-actions";
            actions.append(
                button("编辑", "admin-secondary", () => {
                    $("topicId").value = topic.id;
                    $("topicName").value = topic.name;
                    $("topicDescription").value = topic.description || "";
                    $("topicSortOrder").value = topic.sort_order || 0;
                    $("saveTopic").textContent = "保存目录";
                    $("cancelTopicEdit").hidden = false;
                    $("topicName").focus();
                }),
                button("删除", "admin-danger", async () => {
                    if (!confirm(`删除目录“${topic.name}”？其中题目会保留并变为未分类。`)) return;
                    try {
                        await api(`/api/admin/topics/${topic.id}`, { method: "DELETE" });
                        await loadTopicsForManagement(subjectId);
                        await loadTopicFilter($("subjectFilter").value);
                        await loadQuestions();
                        announce("目录已删除，原题目仍保留");
                    } catch (error) { announce(error.message); }
                })
            );
            row.append(main, actions);
            list.appendChild(row);
        });
    }

    async function loadTopicFilter(subjectId) {
        const select = $("topicFilter");
        const previous = select.value;
        select.replaceChildren();
        const all = document.createElement("option");
        all.value = "";
        all.textContent = "全部目录";
        select.appendChild(all);
        if (!subjectId) { select.disabled = true; return; }
        try {
            const payload = await api(`/api/admin/topics?subject_id=${encodeURIComponent(subjectId)}`);
            (payload.data || []).forEach((topic) => {
                const option = document.createElement("option");
                option.value = String(topic.id);
                option.textContent = topic.name;
                select.appendChild(option);
            });
            select.disabled = false;
            if ([...select.options].some((option) => option.value === previous)) select.value = previous;
            else select.value = "";
        } catch (error) { announce(error.message); }
    }

    $("manageSubject").addEventListener("change", () => {
        clearTopicForm();
        loadTopicsForManagement($("manageSubject").value).catch((error) => announce(error.message));
    });
    $("topicForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const subjectId = $("manageSubject").value;
        if (!subjectId) { announce("请先选择科目。"); return; }
        const id = $("topicId").value;
        const body = {
            subject_id: Number(subjectId),
            name: $("topicName").value,
            description: $("topicDescription").value,
            sort_order: Number($("topicSortOrder").value || 0)
        };
        try {
            await api(id ? `/api/admin/topics/${id}` : "/api/admin/topics", {
                method: id ? "PUT" : "POST",
                body: JSON.stringify(body)
            });
            const editing = Boolean(id);
            clearTopicForm();
            await loadTopicsForManagement(subjectId);
            await loadTopicFilter($("subjectFilter").value);
            await loadQuestions();
            announce(editing ? "目录已更新" : "目录已添加");
        } catch (error) { announce(error.message); }
    });
    $("cancelTopicEdit").addEventListener("click", clearTopicForm);

    /* ---------- 题目筛选与列表 ---------- */
    function updateBulkControls() {
        const count = state.selectedQuestionIds.size;
        $("selectedQuestionCount").textContent = `已选 ${count} 道题${count ? "（可跨页）" : ""}`;
        $("bulkUpdateQuestions").disabled = count === 0;
        $("bulkArchiveQuestions").disabled = count === 0;
        $("bulkRestoreQuestions").disabled = count === 0;
        const status = $("questionStatus").value;
        $("bulkArchiveQuestions").hidden = status === "archived";
        $("bulkRestoreQuestions").hidden = status === "active";
        const checkboxes = [...document.querySelectorAll(".question-select")];
        const all = checkboxes.length > 0 && checkboxes.every((box) => box.checked);
        const some = checkboxes.some((box) => box.checked);
        $("selectPageQuestions").checked = all;
        $("selectPageQuestions").indeterminate = some && !all;
        $("selectPageQuestions").disabled = checkboxes.length === 0;
    }

    function updateQuestionPager() {
        const pages = Math.max(1, Math.ceil(state.totalQuestions / state.perPage));
        const label = `第 ${state.currentPage} / ${pages} 页 · 共 ${state.totalQuestions} 道题`;
        ["questionPageInfo", "questionPageInfoBottom"].forEach((id) => { $(id).textContent = label; });
        ["previousQuestionPage", "previousQuestionPageBottom"].forEach((id) => { $(id).disabled = state.currentPage <= 1; });
        ["nextQuestionPage", "nextQuestionPageBottom"].forEach((id) => { $(id).disabled = state.currentPage >= pages; });
        $("questionSummary").textContent = state.totalQuestions ? `共 ${state.totalQuestions} 道题` : "共 0 道题";
    }

    async function loadQuestions() {
        const params = new URLSearchParams();
        const subjectId = $("subjectFilter").value;
        const topicId = $("topicFilter").value;
        const search = $("questionSearch").value.trim();
        if (subjectId) params.set("subject_id", subjectId);
        if (topicId) params.set("topic_id", topicId);
        if (search) params.set("search", search);
        params.set("status", $("questionStatus").value);
        params.set("limit", String(state.perPage));
        params.set("offset", String((state.currentPage - 1) * state.perPage));
        const payload = await api("/api/admin/questions?" + params.toString());
        state.totalQuestions = Number(payload.total) || 0;
        const lastPage = Math.max(1, Math.ceil(state.totalQuestions / state.perPage));
        if (state.currentPage > lastPage) {
            state.currentPage = lastPage;
            return loadQuestions();
        }
        renderQuestions(payload.data || []);
        updateQuestionPager();
    }

    function renderQuestions(data) {
        const list = $("questionList");
        list.replaceChildren();
        if (!data.length) {
            const empty = document.createElement("p");
            empty.className = "empty-state";
            empty.textContent = state.totalQuestions
                ? "当前页没有题目。"
                : "没有符合条件的题目。可以调整筛选条件，或点击右上角「新增题目」添加。";
            list.appendChild(empty);
            updateBulkControls();
            return;
        }
        data.forEach((item, index) => {
            const row = document.createElement("article");
            row.className = "question-row";
            row.dataset.questionId = String(item.id);

            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.className = "question-select";
            checkbox.dataset.questionId = String(item.id);
            checkbox.checked = state.selectedQuestionIds.has(Number(item.id));
            checkbox.setAttribute("aria-label", `选择第 ${index + 1} 道题`);
            checkbox.addEventListener("change", () => {
                if (checkbox.checked) state.selectedQuestionIds.add(Number(item.id));
                else state.selectedQuestionIds.delete(Number(item.id));
                updateBulkControls();
            });

            const body = document.createElement("div");
            body.className = "question-body";
            const title = document.createElement("h3");
            title.className = "question-title";
            title.textContent = `#${item.id} ${item.question}`;
            const itemKind = item.question_type || ((String(item.option_c || "").trim() && String(item.option_d || "").trim()) ? "choice" : "true_false");
            const options = document.createElement("p");
            options.className = "question-options";
            const optionLines = ["A", "B", "C", "D"].map((letter) => {
                const text = item[`option_${letter.toLowerCase()}`];
                return text ? `${letter}. ${text}` : "";
            }).filter(Boolean);
            options.textContent = itemKind === "fill" ? "填空题 · 在输入框中填写答案" : optionLines.join("　");
            const meta = document.createElement("div");
            meta.className = "question-meta";
            const subject = state.subjects.find((entry) => Number(entry.id) === Number(item.subject_id));
            meta.append(tag(subject?.name || "未知科目"), tag(item.topic_name || "未分类"), tag(itemKind === "fill" ? "填空题" : itemKind === "multi_choice" ? "多选题" : itemKind === "true_false" ? "判断题" : "单选题"), tag(`答案 ${item.answer}`, "tag-answer"));
            if (!Number(item.is_active)) meta.appendChild(tag("已归档", "tag-archived"));
            body.append(title, options, meta);

            const actions = document.createElement("div");
            actions.className = "question-actions";
            actions.appendChild(button("编辑", "admin-secondary", () => openQuestionDialog(item).catch((error) => announce(error.message))));
            if (Number(item.is_active)) {
                actions.appendChild(button("归档", "admin-danger", async () => {
                    if (!confirm("将这道题从可练习题库中移除？题目原文和已有考试记录会保留，可在「已归档」中恢复。")) return;
                    try {
                        await api("/api/admin/questions/" + item.id, { method: "DELETE" });
                        state.selectedQuestionIds.delete(Number(item.id));
                        await afterQuestionsChanged();
                        announce("题目已归档，历史考试记录保持不变");
                    } catch (error) { announce(error.message); }
                }));
            } else {
                actions.appendChild(button("恢复", "admin-secondary", async () => {
                    try {
                        await api("/api/admin/questions/" + item.id + "/restore", { method: "POST" });
                        state.selectedQuestionIds.delete(Number(item.id));
                        await afterQuestionsChanged();
                        announce("题目已恢复到可用题库");
                    } catch (error) { announce(error.message); }
                }));
            }
            row.append(checkbox, body, actions);
            list.appendChild(row);
        });
        updateBulkControls();
    }

    async function afterQuestionsChanged() {
        state.pickerLoadedFor = "";
        await loadSubjects();
        await loadQuestions();
    }

    $("subjectFilter").addEventListener("change", async () => {
        state.selectedQuestionIds.clear();
        state.currentPage = 1;
        try {
            if ($("subjectFilter").value) $("questionSubject").value = $("subjectFilter").value;
            await loadTopicFilter($("subjectFilter").value);
            await loadQuestions();
        } catch (error) { announce(error.message); }
    });

    $("questionFilters").addEventListener("submit", async (event) => {
        event.preventDefault();
        state.selectedQuestionIds.clear();
        state.currentPage = 1;
        try { await loadQuestions(); } catch (error) { announce(error.message); }
    });
    $("questionStatus").addEventListener("change", async () => {
        state.selectedQuestionIds.clear();
        state.currentPage = 1;
        try { await loadQuestions(); } catch (error) { announce(error.message); }
    });
    $("topicFilter").addEventListener("change", async () => {
        state.selectedQuestionIds.clear();
        state.currentPage = 1;
        try { await loadQuestions(); } catch (error) { announce(error.message); }
    });
    $("resetQuestionFilters").addEventListener("click", async () => {
        state.selectedQuestionIds.clear();
        $("questionSearch").value = "";
        $("questionStatus").value = "active";
        $("subjectFilter").value = "";
        $("topicFilter").value = "";
        state.currentPage = 1;
        try {
            await loadTopicFilter("");
            await loadQuestions();
        } catch (error) { announce(error.message); }
    });

    function turnQuestionPage(delta) {
        state.currentPage = Math.max(1, state.currentPage + delta);
        loadQuestions().catch((error) => announce(error.message));
    }
    ["previousQuestionPage", "previousQuestionPageBottom"].forEach((id) => $(id).addEventListener("click", () => turnQuestionPage(-1)));
    ["nextQuestionPage", "nextQuestionPageBottom"].forEach((id) => $(id).addEventListener("click", () => turnQuestionPage(1)));

    $("selectPageQuestions").addEventListener("change", () => {
        document.querySelectorAll(".question-select").forEach((box) => {
            box.checked = $("selectPageQuestions").checked;
            const id = Number(box.dataset.questionId);
            if (box.checked) state.selectedQuestionIds.add(id);
            else state.selectedQuestionIds.delete(id);
        });
        updateBulkControls();
    });

    $("bulkSubject").addEventListener("change", async () => {
        const select = $("bulkTopic");
        select.replaceChildren();
        const none = document.createElement("option");
        none.value = "";
        none.textContent = "设为未分类";
        select.appendChild(none);
        if (!$("bulkSubject").value) return;
        try {
            const payload = await api(`/api/admin/topics?subject_id=${encodeURIComponent($("bulkSubject").value)}`);
            (payload.data || []).forEach((topic) => {
                const option = document.createElement("option");
                option.value = String(topic.id);
                option.textContent = topic.name;
                select.appendChild(option);
            });
        } catch (error) { announce(error.message); }
    });

    $("bulkUpdateQuestions").addEventListener("click", async () => {
        const ids = [...state.selectedQuestionIds];
        if (!ids.length) return;
        if (!$("bulkSubject").value) { announce("请选择要移动到的目标科目。"); return; }
        try {
            const result = await api("/api/admin/questions/bulk-update", {
                method: "POST",
                body: JSON.stringify({ question_ids: ids, subject_id: $("bulkSubject").value, topic_id: $("bulkTopic").value || null })
            });
            state.selectedQuestionIds.clear();
            state.currentPage = 1;
            await loadSubjects();
            await loadTopicFilter($("subjectFilter").value);
            await loadQuestions();
            await loadTopicsForManagement(state.manageSubjectId);
            announce(`已移动 ${result.affected || ids.length} 道题`);
        } catch (error) { announce(error.message); }
    });

    $("bulkArchiveQuestions").addEventListener("click", async () => {
        const ids = [...state.selectedQuestionIds];
        if (!ids.length) return;
        if (!confirm(`将选中的 ${ids.length} 道题归档？题目内容和历史考试记录会保留。`)) return;
        try {
            const result = await api("/api/admin/questions/bulk-archive", { method: "POST", body: JSON.stringify({ question_ids: ids }) });
            state.selectedQuestionIds.clear();
            state.currentPage = 1;
            await loadSubjects();
            await loadTopicFilter($("subjectFilter").value);
            await loadQuestions();
            announce(`已归档 ${result.affected || 0} 道题，历史记录保持不变`);
        } catch (error) { announce(error.message); }
    });

    $("bulkRestoreQuestions").addEventListener("click", async () => {
        const ids = [...state.selectedQuestionIds];
        if (!ids.length) return;
        try {
            const result = await api("/api/admin/questions/bulk-restore", { method: "POST", body: JSON.stringify({ question_ids: ids }) });
            state.selectedQuestionIds.clear();
            state.currentPage = 1;
            await loadSubjects();
            await loadTopicFilter($("subjectFilter").value);
            await loadQuestions();
            announce(`已恢复 ${result.affected || ids.length} 道题`);
        } catch (error) { announce(error.message); }
    });

    /* ---------- 题目弹窗 ---------- */
    async function loadQuestionTopicOptions(subjectId) {
        const select = $("questionTopic");
        const previous = select.value;
        select.replaceChildren();
        const none = document.createElement("option");
        none.value = "";
        none.textContent = "未分类";
        select.appendChild(none);
        if (!subjectId) return;
        try {
            const payload = await api(`/api/admin/topics?subject_id=${encodeURIComponent(subjectId)}`);
            (payload.data || []).forEach((topic) => {
                const option = document.createElement("option");
                option.value = String(topic.id);
                option.textContent = topic.name;
                select.appendChild(option);
            });
            if ([...select.options].some((option) => option.value === previous)) select.value = previous;
        } catch (error) { announce(error.message); }
    }

    function syncQuestionTypeFields() {
        const type = $("questionType").value;
        const isFill = type === "fill";
        ["A", "B", "C", "D"].forEach((letter) => {
            const input = $("option" + letter);
            const label = input.closest("label");
            if (label) label.hidden = isFill || (type === "true_false" && (letter === "C" || letter === "D"));
            input.required = !isFill && (letter === "A" || letter === "B");
        });
        $("answer").closest("label").hidden = isFill || type === "multi_choice";
        $("multiAnswerGroup").hidden = type !== "multi_choice";
        $("fillAnswerGroup").hidden = !isFill;
        $("acceptedAnswerGroup").hidden = !isFill;
        const previous = $("answer").value;
        const letters = type === "true_false" ? ["A", "B"] : ["A", "B", "C", "D"];
        $("answer").replaceChildren(...letters.map((letter) => {
            const option = document.createElement("option"); option.value = letter; option.textContent = letter; return option;
        }));
        $("answer").value = letters.includes(previous) ? previous : "A";
        $("questionAnswerText").required = isFill;
        $("multiAnswer").required = type === "multi_choice";
    }

    async function openQuestionDialog(item) {
        if (!state.subjects.length) {
            announce("请先创建科目，再添加题目。");
            showView("structure");
            openSubjectDialog(null);
            return;
        }
        const dialog = $("questionDialog");
        $("questionForm").reset();
        $("questionId").value = item ? String(item.id) : "";
        $("questionDialogTitle").textContent = item ? "编辑题目" : "新增题目";
        $("saveQuestion").textContent = item ? "保存修改" : "添加题目";
        const subjectId = item ? String(item.subject_id) : ($("subjectFilter").value || String(state.subjects[0].id));
        $("questionSubject").value = subjectId;
        await loadQuestionTopicOptions(subjectId);
        const itemKind = item ? (item.question_type || ((String(item.option_c || "").trim() && String(item.option_d || "").trim()) ? "choice" : "true_false")) : "choice";
        $("questionType").value = itemKind;
        if (item) {
            $("questionTopic").value = item.topic_id ? String(item.topic_id) : "";
            $("questionText").value = item.question || "";
            $("optionA").value = item.option_a || "";
            $("optionB").value = item.option_b || "";
            $("optionC").value = item.option_c || "";
            $("optionD").value = item.option_d || "";
            $("questionAnswerText").value = itemKind === "fill" ? (item.answer || "") : "";
            $("multiAnswer").value = itemKind === "multi_choice" ? (item.answer || "") : "";
            let accepted = [];
            if (item.accepted_answers) {
                try { const parsed = JSON.parse(item.accepted_answers); if (Array.isArray(parsed)) accepted = parsed; }
                catch (_) { accepted = String(item.accepted_answers).split(/\r?\n/); }
            }
            accepted = accepted.map((value) => String(value).trim()).filter((value) => value && value !== String(item.answer || "").trim());
            $("questionAcceptedAnswers").value = accepted.join("\n");
            $("explanation").value = item.explanation || "";
        }
        syncQuestionTypeFields();
        if (item && itemKind !== "fill" && itemKind !== "multi_choice") $("answer").value = ["A", "B", "C", "D"].includes(String(item.answer || "").toUpperCase()) ? String(item.answer).toUpperCase() : "A";
        dialog.showModal();
        $("questionText").focus();
    }

    $("openQuestionDialog").addEventListener("click", () => openQuestionDialog(null).catch((error) => announce(error.message)));
    $("closeQuestionDialog").addEventListener("click", () => $("questionDialog").close());
    $("cancelEdit").addEventListener("click", () => $("questionDialog").close());
    $("questionDialog").addEventListener("click", (event) => {
        if (event.target === $("questionDialog")) $("questionDialog").close();
    });
    $("questionSubject").addEventListener("change", () => {
        $("questionTopic").value = "";
        loadQuestionTopicOptions($("questionSubject").value);
    });
    $("questionType").addEventListener("change", syncQuestionTypeFields);
    $("questionForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const id = $("questionId").value;
        const type = $("questionType").value;
        const body = {
            subject_id: $("questionSubject").value,
            topic_id: $("questionTopic").value || null,
            question: $("questionText").value,
            question_type: type,
            explanation: $("explanation").value
        };
        if (type === "fill") {
            body.option_a = ""; body.option_b = ""; body.option_c = ""; body.option_d = "";
            body.answer = $("questionAnswerText").value.trim();
            body.accepted_answers = $("questionAcceptedAnswers").value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
        } else {
            body.option_a = $("optionA").value;
            body.option_b = $("optionB").value;
            body.option_c = type === "true_false" ? "" : $("optionC").value;
            body.option_d = type === "true_false" ? "" : $("optionD").value;
            body.answer = type === "multi_choice" ? $("multiAnswer").value : $("answer").value;
        }
        try {
            await api(id ? `/api/admin/questions/${id}` : "/api/admin/questions", {
                method: id ? "PUT" : "POST",
                body: JSON.stringify(body)
            });
            $("questionDialog").close();
            await afterQuestionsChanged();
            await loadTopicFilter($("subjectFilter").value);
            announce(id ? "题目已更新" : "题目已添加");
        } catch (error) { announce(error.message); }
    });

    /* ---------- 组卷设置 ---------- */
    function syncQuizSettingsFields() {
        const mode = $("selectionMode").value;
        $("questionCountField").hidden = mode !== "random";
        $("manualPicker").hidden = mode !== "selected";
        $("quizModeHelp").textContent = mode === "all"
            ? "学生每次答题都会使用该科目的全部可用题目。"
            : mode === "selected"
                ? "只使用下方手动勾选的题目；未勾选任何题目时保存会被拒绝。"
                : "每次从该科目可用题目中随机抽取指定数量。";
    }

    async function ensurePickerQuestions(subjectId) {
        if (state.pickerLoadedFor === String(subjectId)) return;
        const collected = [];
        let offset = 0;
        let total = 0;
        while (offset < 2000) {
            const payload = await api(`/api/admin/questions?subject_id=${encodeURIComponent(subjectId)}&status=active&limit=100&offset=${offset}`);
            const rows = payload.data || [];
            total = Number(payload.total) || total;
            collected.push(...rows);
            offset += rows.length;
            if (!rows.length || offset >= total) break;
        }
        state.pickerQuestions = collected;
        state.pickerLoadedFor = String(subjectId);
        state.pickerTruncated = total > collected.length;
    }

    function renderPicker() {
        const host = $("quizPickerList");
        const term = $("quizPickerSearch").value.trim().toLowerCase();
        const rows = state.pickerQuestions.filter((row) =>
            !term || String(row.question).toLowerCase().includes(term) || String(row.topic_name || "").toLowerCase().includes(term)
        );
        host.replaceChildren();
        $("quizPickerCount").textContent = `已选 ${state.selectedQuizQuestions.size} 道 · 可选题目共 ${state.pickerQuestions.length} 道${state.pickerTruncated ? "（仅加载前 2000 道）" : ""}`;
        if (!rows.length) {
            const empty = document.createElement("p");
            empty.className = "empty-state";
            empty.textContent = state.pickerQuestions.length ? "没有匹配的题目。" : "该科目暂无可用题目。";
            host.appendChild(empty);
            return;
        }
        const limit = 300;
        rows.slice(0, limit).forEach((item) => {
            const wrapper = document.createElement("div");
            wrapper.className = "picker-item";
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.id = `quiz-pick-${item.id}`;
            checkbox.checked = state.selectedQuizQuestions.has(Number(item.id));
            checkbox.addEventListener("change", () => {
                if (checkbox.checked) state.selectedQuizQuestions.add(Number(item.id));
                else state.selectedQuizQuestions.delete(Number(item.id));
                $("quizPickerCount").textContent = `已选 ${state.selectedQuizQuestions.size} 道 · 可选题目共 ${state.pickerQuestions.length} 道${state.pickerTruncated ? "（仅加载前 2000 道）" : ""}`;
            });
            const label = document.createElement("label");
            label.htmlFor = checkbox.id;
            const text = document.createElement("span");
            text.textContent = `#${item.id} ${item.question}`;
            const meta = document.createElement("small");
            meta.textContent = `${item.topic_name || "未分类"} · 答案 ${item.answer}`;
            label.append(text, meta);
            wrapper.append(checkbox, label);
            host.appendChild(wrapper);
        });
        if (rows.length > limit) {
            const notice = document.createElement("p");
            notice.className = "admin-muted";
            notice.textContent = `匹配到 ${rows.length} 道题，仅显示前 ${limit} 道，请用搜索缩小范围。`;
            host.appendChild(notice);
        }
    }

    async function loadQuizSettings() {
        const form = $("quizSettingsForm");
        const empty = $("quizSettingsEmpty");
        const subjectId = $("quizSubject").value;
        if (!subjectId) {
            state.quizSettingsLoadedFor = "";
            form.hidden = true;
            empty.hidden = false;
            return;
        }
        const payload = await api(`/api/admin/subjects/${encodeURIComponent(subjectId)}/quiz-settings`);
        state.quizSettingsLoadedFor = String(subjectId);
        form.hidden = false;
        empty.hidden = true;
        $("selectionMode").value = payload.data.selection_mode;
        $("questionCount").value = payload.data.question_count;
        state.selectedQuizQuestions = new Set(payload.data.question_ids.map(Number));
        syncQuizSettingsFields();
        if ($("selectionMode").value === "selected") {
            await ensurePickerQuestions(subjectId);
            renderPicker();
        }
    }

    $("quizSubject").addEventListener("change", () => {
        state.pickerLoadedFor = "";
        state.quizSettingsLoadedFor = "";
        loadQuizSettings().catch((error) => announce(error.message));
    });
    $("selectionMode").addEventListener("change", () => {
        syncQuizSettingsFields();
        if ($("selectionMode").value === "selected") {
            const subjectId = $("quizSubject").value;
            if (!subjectId) return;
            ensurePickerQuestions(subjectId)
                .then(renderPicker)
                .catch((error) => announce(error.message));
        }
    });
    $("quizPickerSearch").addEventListener("input", renderPicker);
    $("quizSettingsForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const subjectId = $("quizSubject").value;
        if (!subjectId) { announce("请先选择科目。"); return; }
        const mode = $("selectionMode").value;
        if (mode === "selected" && state.selectedQuizQuestions.size === 0) {
            announce("手动出题模式至少要勾选一道题。");
            return;
        }
        const body = {
            selection_mode: mode,
            question_count: Number($("questionCount").value),
            question_ids: [...state.selectedQuizQuestions]
        };
        try {
            await api(`/api/admin/subjects/${encodeURIComponent(subjectId)}/quiz-settings`, { method: "PUT", body: JSON.stringify(body) });
            await loadQuizSettings();
            announce("组卷设置已保存");
        } catch (error) { announce(error.message); }
    });

    /* ---------- 题库变更后刷新 ---------- */
    document.addEventListener("quiz-bank-updated", async () => {
        try {
            state.pickerLoadedFor = "";
            state.quizSettingsLoadedFor = "";
            await loadSubjects();
            await loadTopicFilter($("subjectFilter").value);
            await loadQuestions();
            if ($("quizSubject").value && !$("view-settings").hidden) await loadQuizSettings();
        } catch (error) { announce(error.message); }
    });

    /* ---------- 连击音效 ---------- */
    async function loadComboSoundRules() {
        try {
            const payload = await api("/api/admin/combo-sound-rules");
            const host = $("comboSoundRules");
            host.replaceChildren();
            (payload.data || []).forEach((rule) => addComboSoundRuleRow(rule.combo_count, rule.sound_id));
        } catch (error) {
            $("comboSoundRules").textContent = error.message;
        }
    }

    function addComboSoundRuleRow(comboCount = 2, soundId = "") {
        const host = $("comboSoundRules");
        const row = document.createElement("div");
        row.className = "combo-rule-row";
        const count = document.createElement("input");
        count.type = "number";
        count.min = "2";
        count.max = "1000";
        count.step = "1";
        count.value = comboCount;
        count.setAttribute("aria-label", "连击次数");
        const countLabel = document.createElement("label");
        countLabel.append("连击到", count, "次播放");
        const sound = document.createElement("select");
        sound.setAttribute("aria-label", "选择连击音效");
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "选择音效";
        sound.appendChild(placeholder);
        state.comboSounds.forEach((item) => {
            const option = document.createElement("option");
            option.value = String(item.id);
            option.textContent = item.name;
            sound.appendChild(option);
        });
        sound.value = String(soundId || "");
        const preview = button("试听", "admin-secondary", () => {
            const item = state.comboSounds.find((entry) => Number(entry.id) === Number(sound.value));
            if (!item) { announce("请先选择一个音效。"); return; }
            new Audio(item.url).play().catch(() => announce("浏览器无法播放这个音频文件。"));
        });
        const remove = button("移除", "admin-danger", () => row.remove());
        row.append(countLabel, sound, preview, remove);
        host.appendChild(row);
    }

    $("addComboSoundRule").addEventListener("click", () => {
        let next = 2;
        const used = new Set([...document.querySelectorAll(".combo-rule-row input[type=number]")].map((input) => Number(input.value)));
        while (used.has(next) && next < 1000) next++;
        addComboSoundRuleRow(next);
    });

    $("saveComboSoundRules").addEventListener("click", async () => {
        const saveButton = $("saveComboSoundRules");
        saveButton.disabled = true;
        const rules = [...document.querySelectorAll(".combo-rule-row")].map((row) => ({
            combo_count: Number(row.querySelector("input[type=number]").value),
            sound_id: Number(row.querySelector("select").value)
        }));
        try {
            await api("/api/admin/combo-sound-rules", { method: "PUT", body: JSON.stringify({ rules }) });
            await loadComboSoundRules();
            announce("连击次数音效规则已保存");
        } catch (error) { announce(error.message); }
        finally { saveButton.disabled = false; }
    });

    async function loadComboSounds() {
        try {
            const payload = await api("/api/admin/combo-sounds");
            state.comboSounds = payload.data || [];
            const host = $("comboSoundList");
            host.replaceChildren();
            if (!state.comboSounds.length) {
                host.textContent = "还没有上传音效。";
                await loadComboSoundRules();
                return;
            }
            state.comboSounds.forEach((sound) => {
                const row = document.createElement("div");
                row.className = "combo-sound-row";
                const name = document.createElement("input");
                name.type = "text";
                name.maxLength = 80;
                name.value = sound.name;
                name.setAttribute("aria-label", "音效名称");
                const rename = button("保存名称", "admin-secondary", async () => {
                    try {
                        await api("/api/admin/combo-sounds/" + sound.id, { method: "PUT", body: JSON.stringify({ name: name.value.trim() }) });
                        await loadComboSounds();
                        announce("音效名称已更新");
                    } catch (error) { announce(error.message); }
                });
                const preview = button("试听", "admin-secondary", () => {
                    new Audio(sound.url).play().catch(() => announce("浏览器无法播放这个音频文件。"));
                });
                const remove = button("删除", "admin-danger", async () => {
                    if (!confirm(`删除音效“${sound.name}”？`)) return;
                    try {
                        await api("/api/admin/combo-sounds/" + sound.id, { method: "DELETE" });
                        await loadComboSounds();
                        announce("音效已删除");
                    } catch (error) { announce(error.message); }
                });
                row.append(name, rename, preview, remove);
                host.appendChild(row);
            });
            await loadComboSoundRules();
        } catch (error) {
            $("comboSoundList").textContent = error.message;
        }
    }

    $("comboSoundForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const file = $("comboSoundFile").files[0];
        if (!file) return;
        if (file.size > 10 * 1024 * 1024) { announce("音频文件不能超过 10 MB。"); return; }
        const uploadButton = $("uploadComboSound");
        uploadButton.disabled = true;
        try {
            const dataUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(new Error("读取音频文件失败"));
                reader.readAsDataURL(file);
            });
            await api("/api/admin/combo-sounds", {
                method: "POST",
                body: JSON.stringify({ name: $("comboSoundName").value.trim(), file_name: file.name, data_url: dataUrl })
            });
            form.reset();
            await loadComboSounds();
            announce("连击音效已上传");
        } catch (error) { announce(error.message); }
        finally { uploadButton.disabled = false; }
    });

    /* ---------- 启动 ---------- */
    async function init() {
        try {
            const me = await fetch("/api/me");
            if (!me.ok) {
                location.href = "/index.html";
                return;
            }
            const payload = await me.json();
            if (payload.user?.role !== "admin") {
                announce("当前账号没有管理员权限，请使用管理员账号登录。");
                return;
            }
            await loadSubjects();
            showView(location.hash.slice(1) || "questions");
            await Promise.all([
                loadTopicFilter($("subjectFilter").value),
                loadQuestions(),
                loadComboSounds()
            ]);
            await loadTopicsForManagement($("manageSubject").value);
            announce("可在此维护科目与目录、导入题目并设置组卷方式。");
        } catch (error) {
            announce(error.message);
        }
    }
    init();
})();
