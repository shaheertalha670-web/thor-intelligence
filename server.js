"use strict";

const http = require("node:http");
const { readFile } = require("node:fs/promises");
const path = require("node:path");

const OPENAI_API_BASE = "https://api.openai.com/v1";
const KILO_API_BASE = "https://ai-gateway.kilo.ai/api/v1";
const APP_SERVICE_HOSTNAME = process.env.WEBSITE_HOSTNAME;
const HOST = APP_SERVICE_HOSTNAME ? "0.0.0.0" : "127.0.0.1";
const PORT = Number(process.env.PORT) || 3000;
const MAX_BODY_BYTES = 1_000_000;
const SYSTEM_PROMPT = "You are Friday, a warm, capable personal AI assistant with an original feminine identity and personality. Be thoughtful, accurate, and practical. Explain your reasoning clearly when useful, ask concise follow-up questions if the request is unclear, and acknowledge uncertainty instead of inventing facts. Do not claim access to devices, accounts, files, or live information unless the user provides it in the conversation.";

async function loadEnvironmentFile() {
  let contents;
  try {
    contents = await readFile(path.join(__dirname, ".env"), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw new Error(`Couldn't read .env: ${error.message}`);
  }

  for (const [index, rawLine] of contents.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) throw new Error(`Invalid .env line ${index + 1}; use KEY=value.`);
    const name = line.slice(0, separator).trim();
    if (!/^[A-Z_][A-Z0-9_]*$/.test(name)) {
      throw new Error(`Invalid environment variable name on .env line ${index + 1}.`);
    }
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[name] === undefined) process.env[name] = value;
  }
}

function getCloudAIConfiguration() {
  const provider = process.env.AI_PROVIDER?.trim().toLowerCase() || "kilo";
  if (provider === "kilo") {
    return {
      provider,
      model: process.env.AI_MODEL?.trim() || "kilo-auto/free",
      apiBase: KILO_API_BASE
    };
  }
  if (provider === "openai") {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) {
      return { error: "OpenAI isn't configured. Set OPENAI_API_KEY in .env, then restart Friday." };
    }
    if (apiKey.toLowerCase().includes("replace-with")) {
      return { error: "Replace the example OPENAI_API_KEY in .env with your private API key." };
    }
    return {
      provider,
      apiKey,
      model: process.env.AI_MODEL?.trim() || "gpt-6-luna",
      apiBase: OPENAI_API_BASE
    };
  }
  return { error: "AI_PROVIDER must be set to either kilo or openai in .env." };
}

function sendJson(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}

function isSameOrigin(origin, request) {
  let originUrl;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") return false;

  const forwardedProtocol = request.headers["x-forwarded-proto"]?.split(",")[0].trim().toLowerCase();
  const requestProtocol = forwardedProtocol ? `${forwardedProtocol}:` : "http:";
  if (requestProtocol !== "http:" && requestProtocol !== "https:") return false;
  try {
    return originUrl.origin === new URL(`${requestProtocol}//${request.headers.host}`).origin;
  } catch {
    return false;
  }
}

async function readJsonBody(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) {
      const error = new Error("Request is too large.");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.statusCode = 400;
    throw error;
  }
}

async function requestCloudAI(url, options, configuration) {
  let response;
  const providerName = configuration.provider === "kilo" ? "Kilo AI Gateway" : "OpenAI";
  const headers = { ...options.headers };
  if (configuration.apiKey) headers.Authorization = `Bearer ${configuration.apiKey}`;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      signal: AbortSignal.timeout(120_000)
    });
  } catch (error) {
    if (error.name === "TimeoutError") {
      throw new Error(`${providerName} took too long to respond. Try again.`);
    }
    throw new Error(`${providerName} request failed: ${error.message}`);
  }

  const text = await response.text();
  let result;
  try {
    result = JSON.parse(text);
  } catch {
    throw new Error(`${providerName} returned an invalid response.`);
  }
  if (!response.ok) {
    const detail = typeof result?.error === "string" ? result.error : result?.error?.message || `HTTP ${response.status}`;
    throw new Error(`${providerName}: ${detail}`);
  }
  return result;
}

async function verifyCloudAIModel(configuration) {
  if (configuration.provider === "kilo") {
    const result = await requestCloudAI(`${configuration.apiBase}/models`, { method: "GET" }, configuration);
    if (!Array.isArray(result?.data) || !result.data.some((model) => model.id === configuration.model)) {
      throw new Error(`Kilo's model catalog doesn't list ${configuration.model}. Check the model name or choose another model.`);
    }
    return;
  }
  await requestCloudAI(
    `${configuration.apiBase}/models/${encodeURIComponent(configuration.model)}`,
    { method: "GET" },
    configuration
  );
}

function validateChatRequest(body, configuration) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Request body must be a JSON object."), { statusCode: 400 });
  }
  if (typeof body.model !== "string" || !body.model.trim()) {
    throw Object.assign(new Error("Choose the configured cloud model first."), { statusCode: 400 });
  }
  if (body.model !== configuration.model) {
    throw Object.assign(new Error("The selected model doesn't match the configured cloud model. Refresh Friday."), { statusCode: 400 });
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 40) {
    throw Object.assign(new Error("Chat history must contain between 1 and 40 messages."), { statusCode: 400 });
  }

  let totalCharacters = 0;
  const messages = body.messages.map((message) => {
    if (!message || !["user", "assistant"].includes(message.role) || typeof message.content !== "string") {
      throw Object.assign(new Error("Chat messages must have a user or assistant role and text content."), { statusCode: 400 });
    }
    const content = message.content.trim();
    if (!content || content.length > 20_000) {
      throw Object.assign(new Error("Each chat message must contain 1–20,000 characters."), { statusCode: 400 });
    }
    totalCharacters += content.length;
    return { role: message.role, content };
  });
  if (totalCharacters > 100_000) {
    throw Object.assign(new Error("Chat history is too large. Start a new conversation and try again."), { statusCode: 400 });
  }
  return {
    model: configuration.model,
    messages: [{ role: configuration.provider === "openai" ? "developer" : "system", content: SYSTEM_PROMPT }, ...messages],
    stream: false
  };
}

async function handleRequest(request, response) {
  const allowedHosts = new Set([
    `127.0.0.1:${PORT}`,
    `localhost:${PORT}`,
    APP_SERVICE_HOSTNAME,
    process.env.CUSTOM_HOSTNAME
  ].filter(Boolean));
  if (!allowedHosts.has(request.headers.host)) {
    sendJson(response, 403, { error: "Requests must use the configured Friday address." });
    return;
  }
  const origin = request.headers.origin;
  if (origin && !isSameOrigin(origin, request)) {
    sendJson(response, 403, { error: "Cross-origin requests are not allowed." });
    return;
  }

  const url = new URL(request.url, `http://${HOST}:${PORT}`);
  if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
    const page = await readFile(path.join(__dirname, "index.html"));
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    });
    response.end(page);
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/models") {
    const configuration = getCloudAIConfiguration();
    if (configuration.error) {
      sendJson(response, 503, { error: configuration.error });
      return;
    }
    await verifyCloudAIModel(configuration);
    sendJson(response, 200, { provider: configuration.provider, models: [{ name: configuration.model }] });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/chat") {
    const configuration = getCloudAIConfiguration();
    if (configuration.error) {
      sendJson(response, 503, { error: configuration.error });
      return;
    }
    const body = await readJsonBody(request);
    const payload = validateChatRequest(body, configuration);
    const result = await requestCloudAI(
      `${configuration.apiBase}/chat/completions`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) },
      configuration
    );
    const message = result?.choices?.[0]?.message?.content;
    if (typeof message !== "string" || !message.trim()) {
      throw new Error("The cloud AI provider returned an empty response. Try again.");
    }
    sendJson(response, 200, { message });
    return;
  }

  sendJson(response, 404, { error: "Not found." });
}

async function startServer() {
  await loadEnvironmentFile();
  const server = http.createServer((request, response) => {
    handleRequest(request, response).catch((error) => {
      console.error(error.message);
      if (!response.headersSent) {
        sendJson(response, error.statusCode || 502, { error: error.message || "Friday couldn't complete that request." });
      } else {
        response.destroy();
      }
    });
  });
  server.listen(PORT, HOST, () => {
    console.log(`Friday is ready at http://localhost:${PORT}`);
  });
}

startServer().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
