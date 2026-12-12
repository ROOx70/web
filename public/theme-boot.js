/* Rule #7 and #26: apply the saved theme before CSS is parsed to prevent FOUC. */
try{const theme=localStorage.getItem("quiz-theme");document.documentElement.dataset.theme=theme==="dark"?"dark":"light"}catch(_){document.documentElement.dataset.theme="light"}
document.addEventListener("DOMContentLoaded",()=>{const dark=document.documentElement.dataset.theme==="dark";document.querySelectorAll("#themeToggle,#themeButton").forEach(button=>{button.textContent=dark?"切换日间模式":"切换夜间模式";button.setAttribute("aria-pressed",String(dark));});});
