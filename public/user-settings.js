(() => {
    const $ = id => document.getElementById(id);
    const themeNames = ["dark"];
    try {
        const stored = localStorage.getItem("quiz-theme");
        document.documentElement.dataset.theme = themeNames.includes(stored) ? stored : "light";
    } catch (_) { document.documentElement.dataset.theme = "light"; }

    let selectedFile = null;
    let previewUrl = null;
    function showAvatar(url, username) {
        $("avatarInitial").textContent = String(username || "?").trim().slice(0, 1).toUpperCase();
        const image = $("avatarImage");
        if (!url) { image.hidden = true; image.removeAttribute("src"); return; }
        image.src = url;
        image.hidden = false;
        image.onerror = () => { image.hidden = true; image.removeAttribute("src"); };
    }

    // Read the body as text first so HTML errors from a proxy/server don't become an opaque JSON.parse error.
    async function readJsonResponse(response, action) {
        const text = await response.text();
        let payload;
        try { payload = JSON.parse(text); }
        catch (_) {
            if (response.status === 413) throw new Error(`${action}失败：服务器或代理限制了请求大小（HTTP 413）。`);
            if (response.status === 502 || response.status === 503 || response.status === 504) {
                throw new Error(`${action}失败：服务器暂时不可用（HTTP ${response.status}），请确认后端服务已启动。`);
            }
            throw new Error(`${action}失败：服务器返回了非 JSON 内容（HTTP ${response.status}）。请确认网站已部署最新代码，并检查服务器/代理错误日志。`);
        }
        if (!response.ok || !payload.success) throw new Error(payload.message || `${action}失败（HTTP ${response.status}）`);
        return payload;
    }

    function fileToDataUrl(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error("读取图片失败"));
            reader.readAsDataURL(file);
        });
    }

    async function compressAvatar(file) {
        let bitmap;
        try {
            if (window.createImageBitmap) bitmap = await createImageBitmap(file);
            else bitmap = await new Promise((resolve, reject) => {
                const image = new Image();
                image.onload = () => resolve(image);
                image.onerror = () => reject(new Error("无法解析这张图片"));
                image.src = URL.createObjectURL(file);
            });

            const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const context = canvas.getContext("2d");
            if (!context) throw new Error("浏览器无法处理这张图片");
            context.fillStyle = "#ffffff";
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.82));
            if (blob && blob.type === "image/webp") return await fileToDataUrl(blob);
            const jpeg = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.82));
            if (!jpeg) throw new Error("图片压缩失败，请换一张图片重试");
            return await fileToDataUrl(jpeg);
        } finally {
            if (bitmap && typeof bitmap.close === "function") bitmap.close();
        }
    }

    async function loadProfile() {
        try {
            const response = await fetch("/api/profile");
            if (response.status === 401) { location.replace("/index.html"); return; }
            const payload = await readJsonResponse(response, "读取用户信息");
            $("profileUsername").textContent = payload.user.username;
            $("newUsername").value = payload.user.username;
            showAvatar(payload.user.avatar_url, payload.user.username);
            $("profileMessage").textContent = "可在这里管理头像和账号信息。";
        } catch (error) { $("profileMessage").textContent = error.message; }
    }

    $("avatarFile").addEventListener("change", event => {
        selectedFile = event.target.files?.[0] || null;
        $("uploadAvatar").disabled = !selectedFile;
        if (!selectedFile) return;
        if (!["image/png", "image/jpeg", "image/webp"].includes(selectedFile.type) || selectedFile.size > 8 * 1024 * 1024) {
            selectedFile = null;
            event.target.value = "";
            $("uploadAvatar").disabled = true;
            $("profileMessage").textContent = "请选择 PNG、JPG 或 WebP 图片，原始文件不能超过 8 MB。上传前会自动缩小和压缩。";
            return;
        }
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = URL.createObjectURL(selectedFile);
        showAvatar(previewUrl, $("profileUsername").textContent);
    });

    $("avatarForm").addEventListener("submit", async event => {
        event.preventDefault();
        if (!selectedFile) return;
        const button = $("uploadAvatar");
        button.disabled = true;
        $("profileMessage").textContent = "正在压缩并上传头像…";
        try {
            const dataUrl = await compressAvatar(selectedFile);
            const response = await fetch("/api/profile/avatar", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ data_url: dataUrl })
            });
            const payload = await readJsonResponse(response, "头像上传");
            showAvatar(payload.avatar_url, $("profileUsername").textContent);
            $("profileMessage").textContent = "头像已保存，排行榜将显示新头像。";
            selectedFile = null;
            $("avatarFile").value = "";
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            previewUrl = null;
        } catch (error) { $("profileMessage").textContent = error.message; }
        finally { button.disabled = !selectedFile; }
    });

    $("logoutButton").addEventListener("click", async () => {
        const button = $("logoutButton");
        button.disabled = true;
        try {
            const response = await fetch("/api/logout", { method: "POST" });
            await readJsonResponse(response, "退出登录");
            location.replace("/index.html");
        } catch (error) { $("profileMessage").textContent = error.message; button.disabled = false; }
    });

    $("usernameForm").addEventListener("submit", async event => {
        event.preventDefault();
        const button = event.currentTarget.querySelector("button[type=submit]");
        button.disabled = true;
        try {
            const response = await fetch("/api/profile/username", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ username: $("newUsername").value.trim() })
            });
            const payload = await readJsonResponse(response, "修改用户名");
            $("profileUsername").textContent = payload.user.username;
            $("newUsername").value = payload.user.username;
            showAvatar(payload.user.avatar_url, payload.user.username);
            $("profileMessage").textContent = "用户名已更新。";
        } catch (error) { $("profileMessage").textContent = error.message; }
        finally { button.disabled = false; }
    });

    function clearCurrentPasswordError() {
        $("currentPassword").removeAttribute("aria-invalid");
        $("currentPassword").classList.remove("input-error");
        $("currentPasswordError").hidden = true;
        $("currentPasswordError").textContent = "原密码不正确，请重新输入。";
    }
    $("currentPassword").addEventListener("input", clearCurrentPasswordError);

    $("passwordForm").addEventListener("submit", async event => {
        event.preventDefault();
        const passwordForm = event.currentTarget;
        clearCurrentPasswordError();
        $("passwordFormError").hidden = true;
        if ($("newPassword").value !== $("confirmPassword").value) {
            $("confirmPassword").setAttribute("aria-invalid", "true");
            $("confirmPassword").classList.add("input-error");
            $("passwordFormError").textContent = "两次输入的新密码不一致，请重新确认。";
            $("passwordFormError").hidden = false;
            $("confirmPassword").focus();
            return;
        }
        $("confirmPassword").removeAttribute("aria-invalid");
        $("confirmPassword").classList.remove("input-error");
        const button = event.currentTarget.querySelector("button[type=submit]");
        button.disabled = true;
        try {
            const response = await fetch("/api/profile/password", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ current_password: $("currentPassword").value, new_password: $("newPassword").value })
            });
            const text = await response.text();
            let payload;
            try { payload = JSON.parse(text); }
            catch (_) { throw new Error(`服务器返回了非 JSON 内容（HTTP ${response.status}），请稍后重试。`); }
            if (!response.ok || !payload.success) {
                if (response.status === 401) {
                    $("currentPassword").classList.add("input-error");
                    $("currentPassword").setAttribute("aria-invalid", "true");
                    $("currentPasswordError").textContent = "原密码不正确，请重新输入。";
                    $("currentPasswordError").hidden = false;
                    $("currentPassword").focus();
                    return;
                }
                throw new Error(payload.message || "修改密码失败，请检查输入后重试。");
            }
            passwordForm.reset();
            clearCurrentPasswordError();
            $("profileMessage").textContent = "密码已修改成功。";
            $("passwordSuccessDialog").showModal();
        } catch (error) { $("profileMessage").textContent = error.message; }
        finally { button.disabled = false; }
    });
    $("confirmPassword").addEventListener("input", () => {
        $("confirmPassword").removeAttribute("aria-invalid");
        $("confirmPassword").classList.remove("input-error");
        $("passwordFormError").hidden = true;
    });
    $("closePasswordSuccess").addEventListener("click", () => $("passwordSuccessDialog").close());

    const deleteDialog = $("deleteDialog");
    const deleteSlider = $("deleteSlider");
    const deleteSliderWrap = $("deleteSliderWrap");
    function resetDeleteDialog() {
        deleteSlider.value = "0";
        deleteSlider.disabled = true;
        deleteSlider.setAttribute("aria-valuetext", "未确认");
        deleteSliderWrap.style.setProperty("--delete-progress", "0%");
        $("deletePassword").value = "";
        $("deleteError").textContent = "";
    }
    $("openDeleteDialog").addEventListener("click", () => {
        resetDeleteDialog();
        deleteDialog.showModal();
    });
    $("cancelDelete").addEventListener("click", () => deleteDialog.close());
    deleteDialog.addEventListener("close", resetDeleteDialog);
    $("deletePassword").addEventListener("input", () => {
        deleteSlider.disabled = !$("deletePassword").value;
        if (deleteSlider.disabled) {
            deleteSlider.value = "0";
            deleteSliderWrap.style.setProperty("--delete-progress", "0%");
        }
    });
    deleteSlider.addEventListener("input", () => {
        const progress = Number(deleteSlider.value);
        deleteSliderWrap.style.setProperty("--delete-progress", `${progress}%`);
        deleteSlider.setAttribute("aria-valuetext", progress === 100 ? "已确认注销" : `已滑动 ${progress}%`);
        if (progress === 100) deleteAccount();
    });

    let deletingAccount = false;
    async function deleteAccount() {
        if (deletingAccount) return;
        deletingAccount = true;
        deleteSlider.disabled = true;
        $("cancelDelete").disabled = true;
        $("deleteSliderHint").textContent = "正在注销账号并删除相关数据…";
        try {
            const response = await fetch("/api/account", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ current_password: $("deletePassword").value })
            });
            await readJsonResponse(response, "注销账号");
            location.replace("/index.html");
        } catch (error) {
            $("deleteError").textContent = error.message;
            $("deleteSliderHint").textContent = "验证失败，请确认密码后重新滑动。";
            deleteSlider.value = "0";
            deleteSliderWrap.style.setProperty("--delete-progress", "0%");
            deleteSlider.disabled = !$("deletePassword").value;
            $("cancelDelete").disabled = false;
        } finally { deletingAccount = false; }
    }

    loadProfile();
})();
