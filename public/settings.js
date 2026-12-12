(() => {
    const root = document.documentElement;
    const choices = [...document.querySelectorAll("[data-theme-choice]")];
    const status = document.getElementById("themeStatus");
    const supportedThemes = new Set(["light", "dark"]);
    const themeNames = {
        light: "日间模式",
        dark: "夜间模式"
    };

    function applyTheme(theme, announcement = "") {
        if (!supportedThemes.has(theme)) theme = "light";
        root.dataset.theme = theme;
        choices.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.themeChoice === theme)));
        try {
            localStorage.setItem("quiz-theme", theme);
            if (announcement) status.textContent = announcement;
        } catch (_) {
            if (announcement) status.textContent = `${announcement}（浏览器未允许保存偏好）`;
        }
    }

    function changeThemeFrom(theme, sourceButton, announcement) {
        if (!supportedThemes.has(theme)) theme = "light";
        if (root.dataset.theme === theme) {
            applyTheme(theme, announcement);
            return;
        }

        const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        if (reduceMotion || typeof document.startViewTransition !== "function") {
            applyTheme(theme, announcement);
            return;
        }

        const rect = sourceButton.getBoundingClientRect();
        root.style.setProperty("--theme-origin-x", `${rect.left + rect.width / 2}px`);
        root.style.setProperty("--theme-origin-y", `${rect.top + rect.height / 2}px`);
        const diffusionStyles = ["circle", "diamond", "soft-light"];
        root.dataset.themeDiffusion = diffusionStyles[Math.floor(Math.random() * diffusionStyles.length)];

        try {
            const transition = document.startViewTransition(() => applyTheme(theme, announcement));
            const cleanup = () => {
                delete root.dataset.themeDiffusion;
                root.style.removeProperty("--theme-origin-x");
                root.style.removeProperty("--theme-origin-y");
            };
            transition.finished.then(cleanup, cleanup);
        } catch (_) {
            delete root.dataset.themeDiffusion;
            root.style.removeProperty("--theme-origin-x");
            root.style.removeProperty("--theme-origin-y");
            applyTheme(theme, announcement);
        }
    }

    let currentTheme = "light";
    try { currentTheme = localStorage.getItem("quiz-theme") || "light"; } catch (_) {}
    if (!supportedThemes.has(currentTheme)) currentTheme = "light";
    applyTheme(currentTheme);
    loadQuizPreferences();

    async function loadQuizPreferences() {
        const message = document.getElementById("preferencesMessage");
        const host = document.getElementById("soundChoiceList");
        try {
            const response = await fetch("/api/user/preferences");
            if (response.status === 401) {
                message.textContent = "登录后可设置答题顺序和连击音效；主题外观仍可直接使用。";
                return;
            }
            const payload = await response.json();
            if (!response.ok || !payload.success) throw new Error(payload.message || "读取设置失败");

            const preferences = payload.data;
            const questionOrder = preferences.question_order || "sequential";
            const orderChoice = document.querySelector(`input[name="questionOrder"][value="${questionOrder}"]`);
            if (orderChoice) orderChoice.checked = true;
            try { localStorage.setItem("quiz-question-order", questionOrder); } catch (_) {}
            updateChoiceStyles();

            host.replaceChildren();
            const makeChoice = (value, labelText, checked) => {
                const label = document.createElement("label");
                label.className = "sound-choice";
                const radio = document.createElement("input");
                radio.type = "radio";
                radio.name = "comboSoundChoice";
                radio.value = String(value);
                radio.checked = checked;
                const text = document.createElement("span");
                text.textContent = labelText;
                label.append(radio, text);
                return label;
            };
            const addPreview = (url, label) => {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "sound-preview";
                button.textContent = "试听";
                button.setAttribute("aria-label", `试听${label}`);
                button.addEventListener("click", () => {
                    const audio = new Audio(url);
                    audio.play().catch(() => { message.textContent = `浏览器无法播放${label}。`; });
                });
                return button;
            };
            const addSoundRow = (id, name, url, selected) => {
                const row = document.createElement("div");
                row.className = "sound-choice-row";
                row.append(makeChoice(id, name, selected), addPreview(url, name));
                host.appendChild(row);
            };

            host.appendChild(makeChoice("random", "每次随机播放一个音效", preferences.combo_sound_mode === "random"));
            addSoundRow("default", "系统默认音效", "/sounds/correct-answer.wav", preferences.combo_sound_mode === "default");
            if (!preferences.sounds.length) {
                const empty = document.createElement("p");
                empty.className = "empty-sounds";
                empty.textContent = "暂无自定义音效；仍可选择随机播放或系统默认音效。";
                host.appendChild(empty);
            }
            preferences.sounds.forEach(sound => {
                const selected = preferences.combo_sound_mode === "selected" && Number(preferences.combo_sound_id) === Number(sound.id);
                addSoundRow(sound.id, sound.name, sound.url, selected);
            });
        } catch (error) {
            message.textContent = error.message;
        }
    }

    function updateChoiceStyles() {
        document.querySelectorAll(".order-choice").forEach(label => {
            label.classList.toggle("is-selected", Boolean(label.querySelector("input")?.checked));
        });
    }

    document.querySelectorAll(`input[name="questionOrder"]`).forEach(input => input.addEventListener("change", updateChoiceStyles));
    document.getElementById("preferencesForm").addEventListener("submit", async event => {
        event.preventDefault();
        const button = document.getElementById("savePreferences");
        const message = document.getElementById("preferencesMessage");
        const selected = document.querySelector(`input[name="comboSoundChoice"]:checked`);
        const questionOrder = document.querySelector(`input[name="questionOrder"]:checked`)?.value || "sequential";
        const selectedSound = selected?.value && !["random", "default"].includes(selected.value);
        button.disabled = true;
        try {
            const response = await fetch("/api/user/preferences", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    question_order: questionOrder,
                    combo_sound_mode: selected?.value === "default" ? "default" : selectedSound ? "selected" : "random",
                    combo_sound_id: selectedSound ? Number(selected.value) : null
                })
            });
            const payload = await response.json();
            if (!response.ok || !payload.success) throw new Error(payload.message || "保存设置失败");
            message.textContent = "答题顺序和连击音效设置已保存。";
            try { localStorage.setItem("quiz-question-order", questionOrder); } catch (_) {}
            const original = button.textContent;
            button.textContent = "已保存 ✓";
            window.setTimeout(() => { button.textContent = original; }, 1200);
        } catch (error) {
            message.textContent = error.message;
        } finally {
            button.disabled = false;
        }
    });

    choices.forEach(button => button.addEventListener("click", () => {
        const theme = button.dataset.themeChoice;
        changeThemeFrom(theme, button, `已切换为${themeNames[theme]}`);
    }));
})();
