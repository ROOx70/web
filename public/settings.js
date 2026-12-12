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
        try { const response=await fetch("/api/user/preferences"); if(response.status===401){document.getElementById("preferencesMessage").textContent="登录后可设置答题顺序和连击音效；主题外观仍可直接使用。";return} const payload=await response.json(); if(!response.ok||!payload.success)throw new Error(payload.message||"读取设置失败"); const order=document.querySelector(`input[name="questionOrder"][value="${payload.data.question_order||"sequential"}"]`); if(order)order.checked=true;try{localStorage.setItem("quiz-question-order",payload.data.question_order||"sequential")}catch(_){} const effect=document.querySelector(`input[name="wrongAnswerEffect"][value="${payload.data.wrong_answer_effect||"default"}"]`);if(effect)effect.checked=true; document.querySelectorAll(".order-choice").forEach(label=>label.classList.toggle("is-selected",Boolean(label.querySelector("input")?.checked))); const host=document.getElementById("soundChoiceList");host.replaceChildren(); const makeChoice=(value,labelText,checked)=>{const label=document.createElement("label");label.className="sound-choice";const radio=document.createElement("input");radio.type="radio";radio.name="comboSoundChoice";radio.value=String(value);radio.checked=checked;const text=document.createElement("span");text.textContent=labelText;label.append(radio,text);return label};host.appendChild(makeChoice("random","每次随机播放一个音效",payload.data.combo_sound_mode==="random"));const defaultRow=document.createElement("div");defaultRow.className="sound-choice-row";defaultRow.appendChild(makeChoice("default","系统默认音效（原有）",payload.data.combo_sound_mode==="default"));const defaultPreview=document.createElement("button");defaultPreview.type="button";defaultPreview.className="sound-preview";defaultPreview.textContent="试听";defaultPreview.addEventListener("click",()=>{const audio=new Audio("/sounds/correct-answer.wav");audio.play().catch(()=>{document.getElementById("preferencesMessage").textContent="浏览器无法播放系统默认音效。"})});defaultRow.appendChild(defaultPreview);host.appendChild(defaultRow);if(!payload.data.sounds.length){const empty=document.createElement("p");empty.className="empty-sounds";empty.textContent="暂无自定义音效；仍可选择随机播放或系统默认音效。";host.appendChild(empty)}for(const sound of payload.data.sounds){const row=document.createElement("div");row.className="sound-choice-row";const choice=makeChoice(sound.id,sound.name,payload.data.combo_sound_mode==="selected"&&Number(payload.data.combo_sound_id)===Number(sound.id));row.appendChild(choice);const preview=document.createElement("button");preview.type="button";preview.className="sound-preview";preview.textContent="试听";preview.addEventListener("click",()=>{const audio=new Audio(sound.url);audio.play().catch(()=>{document.getElementById("preferencesMessage").textContent="浏览器无法播放这个音效。"})});row.appendChild(preview);host.appendChild(row)} } catch(error){document.getElementById("preferencesMessage").textContent=error.message}
    }
    document.querySelectorAll(`input[name="questionOrder"],input[name="wrongAnswerEffect"]`).forEach(input=>input.addEventListener("change",()=>document.querySelectorAll(".order-choice").forEach(label=>label.classList.toggle("is-selected",Boolean(label.querySelector("input")?.checked)))));
    document.getElementById("preferencesForm").addEventListener("submit",async event=>{event.preventDefault();const button=document.getElementById("savePreferences");button.disabled=true;const selected=document.querySelector(`input[name="comboSoundChoice"]:checked`);const questionOrder=document.querySelector(`input[name="questionOrder"]:checked`)?.value||"sequential";try{const response=await fetch("/api/user/preferences",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({question_order:questionOrder,wrong_answer_effect:document.querySelector(`input[name="wrongAnswerEffect"]:checked`)?.value||"default",combo_sound_mode:selected?.value==="default"?"default":selected?.value&&selected.value!=="random"?"selected":"random",combo_sound_id:selected?.value&&selected.value!=="random"&&selected.value!=="default"?Number(selected.value):null})});const payload=await response.json();if(!response.ok||!payload.success)throw new Error(payload.message||"保存设置失败");document.getElementById("preferencesMessage").textContent="答题顺序、错题动画和连击音效设置已保存。";try{localStorage.setItem("quiz-question-order",questionOrder)}catch(_){}const original=button.textContent;// Rule #17: put the visible confirmation on the save button.
button.textContent="已保存 ✓";window.setTimeout(()=>{button.textContent=original},1200);}catch(error){document.getElementById("preferencesMessage").textContent=error.message}finally{button.disabled=false}});

    // Rule #28: let users preview the saved CSS effect on a sample card.
    const previewButton=document.getElementById("previewWrongEffect");
    previewButton?.addEventListener("click",()=>{
        const demo=document.getElementById("wrongEffectDemo");
        if(!demo)return;
        demo._effectCleanup?.();
        demo.classList.remove("is-correct");
        void demo.offsetWidth;
        demo.classList.add("is-correct");
        let finished=false;
        let timer;
        const cleanup=()=>{if(finished)return;finished=true;window.clearTimeout(timer);demo.classList.remove("is-correct");demo.removeEventListener("animationend",onEnd);demo.removeEventListener("animationcancel",onEnd);delete demo._effectCleanup;};
        const onEnd=event=>{if(event.target===demo&&event.animationName.startsWith("glass-card-"))cleanup();};
        demo._effectCleanup=cleanup;
        demo.addEventListener("animationend",onEnd);
        demo.addEventListener("animationcancel",onEnd);
        timer=window.setTimeout(cleanup,2500);
    });
    choices.forEach(button => button.addEventListener("click", () => {
        const theme = button.dataset.themeChoice;
        changeThemeFrom(theme, button, `已切换为${themeNames[theme]}`);
    }));
})();
