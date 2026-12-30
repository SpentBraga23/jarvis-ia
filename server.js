import express from "express";
import OpenAI from "openai";
import { rateLimit } from "express-rate-limit";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.set("trust proxy", 1);
app.use(express.json({ limit: "40kb" }));
app.use(express.static(path.join(__dirname, "public")));

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10 });
const chatLimiter = rateLimit({ windowMs: 60 * 1000, limit: 20 });

function sign(value) {
  return crypto.createHmac("sha256", process.env.SITE_PASSWORD || "missing")
    .update(value).digest("hex");
}
function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function makeToken() {
  const expires = String(Date.now() + 12 * 60 * 60 * 1000);
  return `${expires}.${sign(expires)}`;
}
function validToken(token) {
  if (!process.env.SITE_PASSWORD || !token) return false;
  const [expires, signature] = String(token).split(".");
  if (!expires || !signature || Number(expires) < Date.now()) return false;
  return safeEqual(signature, sign(expires));
}
function requireAuth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!validToken(token)) return res.status(401).json({ error: "Сессия закончилась. Войди снова." });
  next();
}

app.get("/api/status", (_req, res) => {
  res.json({
    ready: Boolean(process.env.OPENAI_API_KEY && process.env.SITE_PASSWORD),
    model: process.env.OPENAI_MODEL || "gpt-6-luna"
  });
});

app.post("/api/login", loginLimiter, (req, res) => {
  const configured = process.env.SITE_PASSWORD;
  if (!configured) return res.status(503).json({ error: "Пароль сайта ещё не настроен на сервере." });
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!safeEqual(password, configured)) return res.status(401).json({ error: "Неверный пароль." });
  res.json({ token: makeToken() });
});

app.post("/api/chat", chatLimiter, requireAuth, async (req, res) => {
  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({ error: "На сервере ещё не настроен API-ключ ИИ." });
  }

  const messages = req.body?.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 12) {
    return res.status(400).json({ error: "Передай от 1 до 12 последних сообщений." });
  }

  const cleanMessages = [];
  for (const item of messages) {
    if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") {
      return res.status(400).json({ error: "Неверный формат сообщения." });
    }
    const content = item.content.trim().slice(0, 6000);
    if (content) cleanMessages.push({ role: item.role, content });
  }
  if (!cleanMessages.length || cleanMessages.at(-1).role !== "user") {
    return res.status(400).json({ error: "Последнее сообщение должно быть от пользователя." });
  }

  try {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const response = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-6-luna",
      instructions: "Ты JARVIS AI — полезный, дружелюбный ИИ-помощник. Отвечай на русском, если пользователь не попросил другой язык. Будь честным о своих возможностях. Не утверждай, что выполняешь действия вне сайта, если этого не делал.",
      input: cleanMessages
    });
    res.json({ reply: response.output_text || "Не удалось получить текстовый ответ." });
  } catch (error) {
    console.error("OpenAI API error:", error?.status || error?.message || "unknown");
    res.status(502).json({ error: "ИИ временно не ответил. Проверь API-ключ, доступ к модели и лимиты API." });
  }
});

app.use((_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const port = Number(process.env.PORT || 3000);
app.listen(port, "0.0.0.0", () => {
  console.log(`JARVIS AI is running on port ${port}`);
});
