(() => {
    const $ = id => document.getElementById(id);
    let validQuestions = [];
    let previewRows = [];

    async function api(url, options = {}) {
        const response = await fetch(url, { ...options, headers: { "Content-Type": "application/json", ...(options.headers || {}) } });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.success) throw new Error(payload.message || `请求失败（HTTP ${response.status}）`);
        return payload;
    }

    function setOptions(select, rows, placeholder) {
        select.replaceChildren();
        const option = document.createElement("option"); option.value = ""; option.textContent = placeholder; select.appendChild(option);
        rows.forEach(row => { const item = document.createElement("option"); item.value = String(row.id); item.textContent = row.name; select.appendChild(item); });
    }

    async function loadImportSubjects() {
        const selected = $("importSubject").value;
        const payload = await api("/api/admin/subjects");
        setOptions($("importSubject"), payload.data || [], "选择目标科目");
        if ([...$("importSubject").options].some(option => option.value === selected)) $("importSubject").value = selected;
    }

    async function loadImportTopics() {
        const subjectId = $("importSubject").value;
        const select = $("importTopic");
        const selected = select.value;
        setOptions(select, [], "未分类");
        if (!subjectId) return;
        const payload = await api(`/api/admin/topics?subject_id=${encodeURIComponent(subjectId)}`);
        setOptions(select, payload.data || [], "未分类");
        if ([...select.options].some(option => option.value === selected)) select.value = selected;
    }

    function parseDelimited(text, delimiter) {
        const rows = []; let row = [], cell = "", quoted = false;
        for (let index = 0; index < text.length; index++) {
            const character = text[index];
            if (quoted) {
                if (character === '"' && text[index + 1] === '"') { cell += '"'; index++; }
                else if (character === '"') quoted = false;
                else cell += character;
            } else if (character === '"' && cell.length === 0) quoted = true;
            else if (character === delimiter) { row.push(cell); cell = ""; }
            else if (character === "\n" || character === "\r") {
                if (character === "\r" && text[index + 1] === "\n") index++;
                row.push(cell); cell = "";
                if (row.some(value => String(value).trim())) rows.push(row);
                row = [];
            } else cell += character;
        }
        row.push(cell); if (row.some(value => String(value).trim())) rows.push(row);
        return rows;
    }

    function columnIndex(reference) {
        const letters = String(reference || "").match(/^[A-Z]+/i)?.[0]?.toUpperCase() || "A";
        let index = 0; for (const character of letters) index = index * 26 + character.charCodeAt(0) - 64;
        return index - 1;
    }

    async function unzipXlsx(file) {
        const bytes = new Uint8Array(await file.arrayBuffer()), view = new DataView(bytes.buffer);
        let end = -1;
        for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65557); offset--) {
            if (view.getUint32(offset, true) === 0x06054b50) { end = offset; break; }
        }
        if (end < 0) throw new Error("无法读取 XLSX 文件目录");
        const entryCount = view.getUint16(end + 10, true), centralStart = view.getUint32(end + 16, true), entries = new Map();
        let cursor = centralStart;
        for (let index = 0; index < entryCount; index++) {
            if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error("XLSX 压缩包目录损坏");
            const method = view.getUint16(cursor + 10, true), compressedSize = view.getUint32(cursor + 20, true);
            const nameLength = view.getUint16(cursor + 28, true), extraLength = view.getUint16(cursor + 30, true), commentLength = view.getUint16(cursor + 32, true);
            const localOffset = view.getUint32(cursor + 42, true);
            const name = new TextDecoder().decode(bytes.slice(cursor + 46, cursor + 46 + nameLength));
            const localNameLength = view.getUint16(localOffset + 26, true), localExtraLength = view.getUint16(localOffset + 28, true);
            const dataStart = localOffset + 30 + localNameLength + localExtraLength;
            const compressed = bytes.slice(dataStart, dataStart + compressedSize);
            let content;
            if (method === 0) content = compressed;
            else if (method === 8 && typeof DecompressionStream === "function") {
                const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
                content = new Uint8Array(await new Response(stream).arrayBuffer());
            } else throw new Error("浏览器无法解压此 XLSX 文件，请另存为 CSV 后导入");
            entries.set(name, new TextDecoder().decode(content));
            cursor += 46 + nameLength + extraLength + commentLength;
        }
        return entries;
    }

    async function parseXlsx(file) {
        const entries = await unzipXlsx(file);
        const sheet = entries.get("xl/worksheets/sheet1.xml");
        if (!sheet) throw new Error("XLSX 工作簿中没有可读取的第一个工作表");
        const xml = new DOMParser().parseFromString(sheet, "application/xml");
        if (xml.querySelector("parsererror")) throw new Error("XLSX 工作表格式无效");
        const sharedXml = entries.get("xl/sharedStrings.xml");
        const shared = sharedXml ? [...new DOMParser().parseFromString(sharedXml, "application/xml").getElementsByTagName("si")].map(item => [...item.getElementsByTagName("t")].map(node => node.textContent || "").join("")) : [];
        return [...xml.getElementsByTagName("row")].map(rowNode => {
            const row = [];
            [...rowNode.getElementsByTagName("c")].forEach(cell => {
                const index = columnIndex(cell.getAttribute("r")), type = cell.getAttribute("t");
                const valueNode = cell.getElementsByTagName("v")[0];
                const inlineNode = cell.getElementsByTagName("is")[0];
                let value = valueNode?.textContent || (inlineNode ? [...inlineNode.getElementsByTagName("t")].map(node => node.textContent || "").join("") : "");
                if (type === "s") value = shared[Number(value)] || "";
                row[index] = value;
            });
            return row.map(value => value || "");
        }).filter(row => row.some(value => String(value).trim()));
    }

    const aliases = {
        question: ["question", "题目", "题干", "问题", "questiontext"],
        option_a: ["option_a", "optiona", "a", "选项a", "a选项", "选项1"],
        option_b: ["option_b", "optionb", "b", "选项b", "b选项", "选项2"],
        option_c: ["option_c", "optionc", "c", "选项c", "c选项", "选项3"],
        option_d: ["option_d", "optiond", "d", "选项d", "d选项", "选项4"],
        answer: ["answer", "答案", "正确答案", "正确选项"],
        question_type: ["question_type", "questiontype", "题型", "类型"],
        accepted_answers: ["accepted_answers", "acceptedanswers", "可接受答案", "其他答案"],
        explanation: ["explanation", "解析", "说明"]
    };
    const normalizeHeader = value => String(value || "").trim().toLowerCase().replace(/[\s＿_：:（）()\-]/g, "");

    function rowsToObjects(rows) {
        if (!rows.length) return [];
        const first = rows[0].map(normalizeHeader);
        const headered = first.some(value => aliases.question.includes(value));
        const headers = headered ? first : ["question", "option_a", "option_b", "option_c", "option_d", "answer", "explanation"];
        const dataRows = headered ? rows.slice(1) : rows;
        return dataRows.map(row => {
            const result = {};
            Object.keys(aliases).forEach(key => {
                const column = headers.findIndex(header => aliases[key].includes(normalizeHeader(header)));
                if (column >= 0) result[key] = row[column] ?? "";
            });
            return result;
        });
    }

    function normalizeQuestion(row) {
        const result = {};
        Object.keys(aliases).forEach(key => {
            const matchingKey = Object.keys(row || {}).find(candidate => aliases[key].includes(normalizeHeader(candidate)));
            if (matchingKey !== undefined) result[key] = row[matchingKey] ?? "";
        });
        if (Array.isArray(row?.options)) ["option_a", "option_b", "option_c", "option_d"].forEach((key, index) => { result[key] = row.options[index] ?? result[key] ?? ""; });
        result.question = String(result.question || "").trim();
        ["option_a", "option_b", "option_c", "option_d", "explanation"].forEach(key => result[key] = String(result[key] || "").trim());
        const rawType = String(result.question_type || "").trim().toLowerCase();
        const typeMap = { "choice": "choice", "single": "choice", "单选题": "choice", "选择": "choice", "multi_choice": "multi_choice", "multi": "multi_choice", "多选题": "multi_choice", "多选": "multi_choice", "true_false": "true_false", "judge": "true_false", "判断题": "true_false", "判断": "true_false", "fill": "fill", "fill_blank": "fill", "填空题": "fill", "填空": "fill" };
        const type = rawType ? (typeMap[rawType] || rawType) : ((result.option_c && result.option_d) ? "choice" : "true_false");
        result.question_type = type;
        result.answer = String(result.answer || "").trim();
        if (type !== "fill") result.answer = result.answer.toUpperCase();
        if (type === "fill") {
            ["option_a", "option_b", "option_c", "option_d"].forEach(key => { result[key] = ""; });
            let accepted = result.accepted_answers;
            if (Array.isArray(accepted)) accepted = accepted.map(value => String(value).trim()).filter(Boolean);
            else {
                const raw = String(accepted || "").trim();
                try { accepted = raw.startsWith("[") ? JSON.parse(raw) : (raw ? raw.split(/\r?\n/).map(value => value.trim()).filter(Boolean) : []); }
                catch (_) { accepted = raw.split(/\r?\n/).map(value => value.trim()).filter(Boolean); }
            }
            result.accepted_answers = Array.isArray(accepted) ? accepted : [];
        }
        return result;
    }

    function inspectRows(rows) {
        const seen = new Set();
        previewRows = rows.map((source, index) => {
            const question = normalizeQuestion(source), hasC = Boolean(question.option_c), hasD = Boolean(question.option_d);
            let error = "";
            if (question.question_type === "fill") {
                if (!question.question || !question.answer) error = "缺少题干或参考答案";
            } else if (["true_false", "choice", "multi_choice"].includes(question.question_type)) {
                if (!question.question || !question.option_a || !question.option_b) error = "缺少题干或 A/B 选项";
                else if (hasC !== hasD) error = "C、D 选项需同时填写";
                else if (question.question_type === "multi_choice") {
                    const cleaned = question.answer.replace(/[\s,，、;；]+/g, "");
                    const allowed = hasC ? "ABCD" : "AB";
                    if (!/^[A-D]+$/.test(cleaned) || new Set(cleaned).size < 2 || [...cleaned].some((letter) => !allowed.includes(letter))) error = "多选题答案应为至少两个有效选项字母（如 ABD）";
                } else if (!(hasC ? ["A", "B", "C", "D"] : ["A", "B"]).includes(question.answer)) error = "正确答案必须是有效选项字母";
                else if (question.question_type === "true_false" && (hasC || hasD)) error = "判断题只填写 A/B 两个选项";
            } else error = "题型无效（可用 choice / multi_choice / true_false / fill）";
            const key = question.question.replace(/\s+/g, " ").toLocaleLowerCase();
            if (!error && seen.has(key)) error = "文件中题干重复";
            if (!error) seen.add(key);
            return { line: index + 2, question, error };
        });
        validQuestions = previewRows.filter(item => !item.error).map(item => item.question);
        const tbody = $("questionImportPreview").querySelector("tbody"); tbody.replaceChildren();
        previewRows.slice(0, 100).forEach(item => {
            const row = document.createElement("tr");
            const line = document.createElement("td"); line.textContent = String(item.line);
            const state = document.createElement("td"); state.textContent = item.error ? item.error : "可导入"; state.className = item.error ? "import-invalid" : "import-valid";
            const question = document.createElement("td"); question.textContent = item.question.question || "（题干为空）";
            const answer = document.createElement("td"); answer.textContent = item.question.answer || "—";
            row.append(line, state, question, answer); tbody.appendChild(row);
        });
        const invalidCount = previewRows.length - validQuestions.length;
        $("questionImportSummary").textContent = `识别 ${previewRows.length} 行 · ${validQuestions.length} 行有效 · ${invalidCount} 行需检查${previewRows.length > 100 ? " · 预览仅显示前 100 行" : ""}`;
        $("executeQuestionImport").disabled = validQuestions.length === 0 || validQuestions.length > 1000;
        if (validQuestions.length > 1000) $("questionImportSummary").textContent += " · 单次最多导入 1000 道，请拆分文件";
    }

    async function parseFile(file) {
        if (file.size > 15 * 1024 * 1024) throw new Error("文件不能超过 15 MB");
        const extension = file.name.split(".").pop().toLowerCase();
        if (extension === "xlsx") return rowsToObjects(await parseXlsx(file));
        if (extension === "json") {
            const parsed = JSON.parse(await file.text());
            if (parsed?.format === "quiz-question-bank") throw new Error("这是完整题库备份，请使用下方“题库备份”区域恢复");
            const rows = Array.isArray(parsed) ? parsed : parsed.questions || parsed.data;
            if (!Array.isArray(rows)) throw new Error("JSON 文件应为题目数组或包含 questions/data 数组");
            return rows;
        }
        const text = await file.text();
        let delimiter = extension === "tsv" ? "\t" : ",";
        if (extension === "txt") {
            const firstLine = text.split(/\r?\n/, 1)[0] || "";
            delimiter = firstLine.includes("\t") ? "\t" : firstLine.includes("|") ? "|" : firstLine.includes(",") ? "," : "|";
        }
        return rowsToObjects(parseDelimited(text.replace(/^\uFEFF/, ""), delimiter));
    }

    $("importSubject").addEventListener("change", () => loadImportTopics().catch(error => { $("questionImportSummary").textContent = error.message; }));
    $("previewQuestionImport").addEventListener("click", async () => {
        const file = $("questionImportFile").files?.[0];
        if (!file) { $("questionImportSummary").textContent = "请先选择题目文件。"; return; }
        const button = $("previewQuestionImport"); button.disabled = true;
        try { inspectRows(await parseFile(file)); }
        catch (error) { validQuestions = []; previewRows = []; $("questionImportSummary").textContent = error.message; $("executeQuestionImport").disabled = true; }
        finally { button.disabled = false; }
    });
    $("executeQuestionImport").addEventListener("click", async () => {
        if (!validQuestions.length) return;
        if (!$("importSubject").value) { $("questionImportSummary").textContent = "请先选择目标科目。"; return; }
        const button = $("executeQuestionImport"); button.disabled = true;
        try {
            const result = await api("/api/admin/questions/import", { method: "POST", body: JSON.stringify({ subject_id: Number($("importSubject").value), topic_id: $("importTopic").value || null, questions: validQuestions }) });
            $("questionImportSummary").textContent = result.message;
            $("questionImportFile").value = ""; validQuestions = []; previewRows = [];
            $("questionImportPreview").querySelector("tbody").replaceChildren();
            await loadImportSubjects();
            document.dispatchEvent(new CustomEvent("quiz-bank-updated"));
        } catch (error) { $("questionImportSummary").textContent = error.message; }
        finally { button.disabled = validQuestions.length === 0; }
    });
    $("downloadQuestionTemplate").addEventListener("click", () => {
        const content = "question,option_a,option_b,option_c,option_d,answer,explanation\r\n示例题目,选项A,选项B,选项C,选项D,A,题目解析\r\n";
        const url = URL.createObjectURL(new Blob(["\uFEFF", content], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a"); link.href = url; link.download = "题库导入模板.csv"; link.click(); URL.revokeObjectURL(url);
    });

    $("exportQuestionBank").addEventListener("click", async () => {
        const status = $("bankBackupStatus"), button = $("exportQuestionBank"); button.disabled = true; status.textContent = "正在导出完整题库…";
        try { const result = await api("/api/admin/question-bank/backup"); const url = URL.createObjectURL(new Blob([JSON.stringify(result.data, null, 2)], { type: "application/json" })); const link = document.createElement("a"); link.href = url; link.download = `答题系统题库备份-${new Date().toISOString().slice(0, 10)}.json`; link.click(); URL.revokeObjectURL(url); status.textContent = `已导出 ${result.data.questions.length} 道题。`; }
        catch (error) { status.textContent = error.message; } finally { button.disabled = false; }
    });
    $("chooseBankRestore").addEventListener("click", () => $("bankRestoreFile").click());
    $("bankRestoreFile").addEventListener("change", async () => {
        const file = $("bankRestoreFile").files?.[0], status = $("bankBackupStatus"), button = $("chooseBankRestore");
        if (!file) return;
        if (file.size > 15 * 1024 * 1024) { status.textContent = "备份文件不能超过 15 MB。"; $("bankRestoreFile").value = ""; return; }
        button.disabled = true; status.textContent = "正在校验并合并题库备份…";
        try { const backup = JSON.parse(await file.text()); const result = await api("/api/admin/question-bank/restore", { method: "POST", body: JSON.stringify(backup) }); status.textContent = result.message; await loadImportSubjects(); document.dispatchEvent(new CustomEvent("quiz-bank-updated")); }
        catch (error) { status.textContent = error instanceof SyntaxError ? "这个文件不是有效的 JSON 备份。" : error.message; }
        finally { button.disabled = false; $("bankRestoreFile").value = ""; }
    });
    document.addEventListener("quiz-subjects-updated", () => { loadImportSubjects().catch(() => {}); });
    loadImportSubjects().catch(error => { $("questionImportSummary").textContent = error.message; });
})();
