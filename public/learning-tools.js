(() => {
    const downloadButton = document.getElementById("downloadUserBackup");
    const chooseButton = document.getElementById("chooseUserBackup");
    const fileInput = document.getElementById("userBackupFile");
    const status = document.getElementById("backupStatus");
    if (!downloadButton || !chooseButton || !fileInput || !status) return;

    async function readPayload(response) {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.success) throw new Error(payload.message || "请求失败");
        return payload.data ?? payload;
    }

    downloadButton.addEventListener("click", async () => {
        downloadButton.disabled = true;
        status.textContent = "正在准备备份…";
        try {
            const response = await fetch("/api/user/backup");
            const data = await readPayload(response);
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `答题系统个人备份-${new Date().toISOString().slice(0, 10)}.json`;
            link.click();
            URL.revokeObjectURL(url);
            status.textContent = "备份已下载。请将文件保存在安全的位置。";
        } catch (error) {
            status.textContent = error.message;
        } finally {
            downloadButton.disabled = false;
        }
    });

    chooseButton.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        if (file.size > 15 * 1024 * 1024) {
            status.textContent = "备份文件不能超过 15 MB。";
            fileInput.value = "";
            return;
        }
        chooseButton.disabled = true;
        status.textContent = "正在读取并合并备份…";
        try {
            const backup = JSON.parse(await file.text());
            const response = await fetch("/api/user/backup/restore", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(backup)
            });
            const result = await readPayload(response);
            status.textContent = result.message || "备份已合并恢复。";
        } catch (error) {
            status.textContent = error instanceof SyntaxError ? "这个文件不是有效的 JSON 备份。" : error.message;
        } finally {
            chooseButton.disabled = false;
            fileInput.value = "";
        }
    });
})();
