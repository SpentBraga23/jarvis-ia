const $ = (id) => document.getElementById(id);
const overlay = $("loginOverlay");
const messagesEl = $("messages");
const welcome = $("welcome");
const form = $("chatForm");
const promptBox = $("prompt");
const sendButton = $("send");
let token = sessionStorage.getItem("jarvis_token") || "";
let history = [];
let busy = false;

async function checkStatus() {
  try {
    const r = await fetch("/api/status");
    const s = await r.json();
    $("modelLabel").textContent = s.ready ? `Онлайн · ${s.model}` : "Нужна настройка API";
  } catch { $("modelLabel").textContent = "Нет связи с сервером"; }
}
function setLoggedIn(value) {
  overlay.style.display = value ? "none" : "grid";
}
function addMessage(role, content, typing = false) {
  const row = document.createElement("div");
  row.className = `message ${role}`;
  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = role === "assistant" ? "J" : "В";
  const bubble = document.createElement("div");
  bubble.className = "bubble" + (typing ? " typing" : "");
  bubble.textContent = content;
  row.append(avatar, bubble);
  messagesEl.append(row);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return { row, bubble };
}
function showChat() {
  welcome.style.display = "none";
  messagesEl.style.display = "block";
}
function resetChat() {
  history = [];
  messagesEl.replaceChildren();
  messagesEl.style.display = "none";
  welcome.style.display = "block";
}
$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("loginError").textContent = "";
  try {
    const response = await fetch("/api/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: $("sitePassword").value })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Не удалось войти.");
    token = data.token;
    sessionStorage.setItem("jarvis_token", token);
    $("sitePassword").value = "";
    setLoggedIn(true);
  } catch (e) { $("loginError").textContent = e.message; }
});
$("logout").addEventListener("click", () => {
  token = "";
  sessionStorage.removeItem("jarvis_token");
  setLoggedIn(false);
});
$("newChat").addEventListener("click", resetChat);
document.querySelectorAll("[data-prompt]").forEach(button => {
  button.addEventListener("click", () => {
    promptBox.value = button.dataset.prompt;
    promptBox.focus();
    promptBox.dispatchEvent(new Event("input"));
  });
});
promptBox.addEventListener("input", () => {
  promptBox.style.height = "auto";
  promptBox.style.height = `${Math.min(promptBox.scrollHeight, 140)}px`;
});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = promptBox.value.trim();
  if (!text || busy) return;
  showChat();
  history.push({ role: "user", content: text });
  addMessage("user", text);
  promptBox.value = "";
  promptBox.style.height = "auto";
  busy = true;
  sendButton.disabled = true;
  const pending = addMessage("assistant", "JARVIS обрабатывает запрос…", true);
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
      body: JSON.stringify({ messages: history.slice(-12) })
    });
    const data = await response.json();
    if (response.status === 401) {
      token = "";
      sessionStorage.removeItem("jarvis_token");
      setLoggedIn(false);
      throw new Error("Сессия закончилась. Войди снова.");
    }
    if (!response.ok) throw new Error(data.error || "Ошибка запроса.");
    pending.bubble.classList.remove("typing");
    pending.bubble.textContent = data.reply;
    history.push({ role: "assistant", content: data.reply });
  } catch (error) {
    pending.bubble.classList.remove("typing");
    pending.bubble.textContent = `Не получилось: ${error.message}`;
  } finally {
    busy = false;
    sendButton.disabled = false;
    messagesEl.scrollTop = messagesEl.scrollHeight;
    promptBox.focus();
  }
});
checkStatus();
setLoggedIn(!token);
