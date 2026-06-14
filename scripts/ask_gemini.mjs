#!/usr/bin/env node

import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import process from "node:process";
import tls from "node:tls";
import { fileURLToPath } from "node:url";

const DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const DEFAULT_MODEL = "gemini-2.5-pro";

function loadDotEnvFile(filePath, { override = false } = {}) {
  if (!fs.existsSync(filePath)) return;
  const text = fs.readFileSync(filePath, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const key = match[1];
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (override || !(key in process.env)) process.env[key] = value;
  }
}

function loadLocalEnv() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const skillDir = path.resolve(scriptDir, "..");
  const candidates = [
    [path.resolve(process.cwd(), ".env.local"), false],
    [path.resolve(skillDir, ".env.local"), true],
  ];
  for (const [candidate, override] of candidates) loadDotEnvFile(candidate, { override });
}

function parseArgs(argv) {
  const options = {
    mode: null,
    output: null,
    task: null,
    taskFile: null,
    model: null,
    baseUrl: null,
    apiStyle: null,
    dryRun: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--html" || arg === "--svg" || arg === "--text") {
      if (options.mode) fail("Choose only one output mode: --html, --svg, or --text.");
      options.mode = arg.slice(2);
    } else if (arg === "--task") {
      options.task = requireValue(argv, ++i, "--task");
    } else if (arg === "--task-file") {
      options.taskFile = requireValue(argv, ++i, "--task-file");
    } else if (arg === "-o" || arg === "--output") {
      options.output = requireValue(argv, ++i, arg);
    } else if (arg === "--model") {
      options.model = requireValue(argv, ++i, "--model");
    } else if (arg === "--base-url") {
      options.baseUrl = requireValue(argv, ++i, "--base-url");
    } else if (arg === "--api-style") {
      options.apiStyle = requireValue(argv, ++i, "--api-style");
    } else if (arg === "--dry-run") {
      options.dryRun = true;
    } else {
      fail(`Unknown argument: ${arg}`);
    }
  }

  options.mode ??= "text";
  return options;
}

function requireValue(argv, index, flag) {
  if (index >= argv.length || argv[index].startsWith("--")) {
    fail(`Missing value for ${flag}.`);
  }
  return argv[index];
}

function usage() {
  return `Usage:
  node scripts/ask_gemini.mjs --task "<brief>" --text
  node scripts/ask_gemini.mjs --task "<brief>" --html -o design.html
  node scripts/ask_gemini.mjs --task-file brief.md --svg -o icon.svg

Options:
  --text | --html | --svg       Output mode. Defaults to --text.
  --task "<brief>"              Design brief to send to Gemini.
  --task-file <path>            Read design brief from a file.
  -o, --output <path>           Write Gemini output to a file.
  --model <name>                Override GEMINI_DESIGN_MODEL.
  --base-url <url>              Override GEMINI_DESIGN_BASE_URL.
  --api-style native|openai     Override GEMINI_DESIGN_API_STYLE.
  --dry-run                     Print resolved prompt/config without API call.
  -h, --help                    Show this help.
`;
}

function fail(message, code = 1) {
  console.error(`Error: ${message}`);
  console.error("");
  console.error(usage());
  process.exit(code);
}

function readTask(options) {
  if (options.task && options.taskFile) {
    fail("Use either --task or --task-file, not both.");
  }
  if (options.task) return options.task.trim();
  if (options.taskFile) {
    const filePath = path.resolve(options.taskFile);
    return fs.readFileSync(filePath, "utf8").trim();
  }
  fail("Provide a design brief with --task or --task-file.");
}

function buildPrompt(task, mode) {
  const modeInstructions = {
    text: [
      "Return concise Markdown.",
      "Focus on design rationale, layout, interaction states, visual hierarchy, and implementation notes.",
      "Do not include repository edits or shell commands.",
    ],
    html: [
      "Return one complete standalone HTML document.",
      "Use inline CSS and minimal inline JavaScript only if interaction is necessary.",
      "Do not wrap the answer in Markdown fences.",
      "Prioritize responsive layout, accessibility, realistic content density, and polished UI details.",
    ],
    svg: [
      "Return inline SVG only.",
      "Do not wrap the answer in Markdown fences.",
      "Include a viewBox, accessible title/desc elements, and scalable shapes.",
    ],
  };

  return [
    "You are Gemini acting as a design collaborator for Codex.",
    "Codex is the production agent and will handle implementation, cleanup, testing, and integration.",
    "Your job is to provide high-quality design output that Codex can adapt.",
    "",
    `Requested output mode: ${mode}`,
    ...modeInstructions[mode],
    "",
    "Design brief:",
    task,
  ].join("\n");
}

function resolveConfig(options) {
  const apiStyle = (options.apiStyle || process.env.GEMINI_DESIGN_API_STYLE || "native").toLowerCase();
  if (!["native", "openai"].includes(apiStyle)) {
    fail("GEMINI_DESIGN_API_STYLE must be 'native' or 'openai'.");
  }
  return {
    apiKey: process.env.GEMINI_DESIGN_API_KEY || "",
    model: options.model || process.env.GEMINI_DESIGN_MODEL || DEFAULT_MODEL,
    baseUrl: trimTrailingSlash(options.baseUrl || process.env.GEMINI_DESIGN_BASE_URL || DEFAULT_BASE_URL),
    apiStyle,
    proxy:
      process.env.GEMINI_DESIGN_PROXY ||
      process.env.HTTPS_PROXY ||
      process.env.HTTP_PROXY ||
      process.env.ALL_PROXY ||
      "",
  };
}

function trimTrailingSlash(value) {
  return String(value).replace(/\/+$/, "");
}

async function callGeminiNative(config, prompt) {
  const modelPath = config.model.startsWith("models/")
    ? config.model
    : `models/${config.model}`;
  const url = `${config.baseUrl}/${modelPath}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
  const data = await postJson(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.7 },
    }),
    proxy: config.proxy,
  });
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((part) => part.text || "").join("").trim();
  if (!text) throw new Error("Gemini native API returned no text output.");
  return text;
}

async function callGeminiOpenAI(config, prompt) {
  const url = `${config.baseUrl}/chat/completions`;
  const data = await postJson(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.7,
    }),
    proxy: config.proxy,
  });
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("OpenAI-compatible Gemini endpoint returned no text output.");
  return text;
}

async function postJson(url, options) {
  const response = options.proxy
    ? await requestViaHttpProxy(url, options)
    : await requestDirect(url, options);
  const text = response.body;
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`API returned non-JSON response (${response.statusCode}): ${text.slice(0, 500)}`);
  }
  if (response.statusCode < 200 || response.statusCode >= 300) {
    const detail = data?.error?.message || JSON.stringify(data).slice(0, 500);
    throw new Error(`API request failed (${response.statusCode}): ${detail}`);
  }
  return data;
}

function requestDirect(url, options) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const transport = target.protocol === "https:" ? https : http;
    const body = options.body || "";
    const request = transport.request(
      {
        method: options.method || "POST",
        hostname: target.hostname,
        port: target.port || (target.protocol === "https:" ? 443 : 80),
        path: `${target.pathname}${target.search}`,
        headers: {
          ...options.headers,
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (response) => collectResponse(response, resolve),
    );
    request.on("error", reject);
    request.setTimeout(30000, () => request.destroy(new Error("Request timed out")));
    request.end(body);
  });
}

function requestViaHttpProxy(url, options) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const proxy = new URL(options.proxy);
    if (proxy.protocol !== "http:") {
      reject(new Error("Only http:// proxies are supported by GEMINI_DESIGN_PROXY."));
      return;
    }
    if (target.protocol !== "https:") {
      reject(new Error("Proxy mode currently supports https:// Gemini endpoints only."));
      return;
    }

    const proxySocket = net.connect(Number(proxy.port || 80), proxy.hostname);
    proxySocket.setTimeout(30000, () => proxySocket.destroy(new Error("Proxy connection timed out")));
    proxySocket.once("error", reject);
    proxySocket.once("connect", () => {
      const authHeader = proxy.username
        ? `Proxy-Authorization: Basic ${Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString("base64")}\r\n`
        : "";
      proxySocket.write(
        `CONNECT ${target.hostname}:443 HTTP/1.1\r\n` +
          `Host: ${target.hostname}:443\r\n` +
          authHeader +
          "\r\n",
      );
    });

    let proxyBuffer = Buffer.alloc(0);
    proxySocket.on("data", function onProxyData(chunk) {
      proxyBuffer = Buffer.concat([proxyBuffer, chunk]);
      const headerEnd = proxyBuffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) return;

      proxySocket.off("data", onProxyData);
      const header = proxyBuffer.slice(0, headerEnd).toString("latin1");
      const rest = proxyBuffer.slice(headerEnd + 4);
      if (!/^HTTP\/1\.[01] 200\b/.test(header)) {
        reject(new Error(`Proxy CONNECT failed: ${header.split("\r\n")[0]}`));
        proxySocket.destroy();
        return;
      }

      const tlsSocket = tls.connect({
        socket: proxySocket,
        servername: target.hostname,
      });
      tlsSocket.once("secureConnect", () => {
        if (rest.length) tlsSocket.unshift(rest);
        writeRawHttpsRequest(tlsSocket, target, options, resolve, reject);
      });
      tlsSocket.once("error", reject);
    });
  });
}

function writeRawHttpsRequest(socket, target, options, resolve, reject) {
  const body = options.body || "";
  const headers = {
    ...options.headers,
    Host: target.hostname,
    "Content-Length": Buffer.byteLength(body),
    Connection: "close",
  };
  const headerText = Object.entries(headers)
    .map(([key, value]) => `${key}: ${value}`)
    .join("\r\n");
  socket.write(
    `${options.method || "POST"} ${target.pathname}${target.search} HTTP/1.1\r\n` +
      `${headerText}\r\n\r\n` +
      body,
  );

  const chunks = [];
  socket.on("data", (chunk) => chunks.push(chunk));
  socket.on("end", () => {
    try {
      resolve(parseRawHttpResponse(Buffer.concat(chunks)));
    } catch (error) {
      reject(error);
    }
  });
  socket.on("error", reject);
  socket.setTimeout(30000, () => socket.destroy(new Error("Request timed out")));
}

function parseRawHttpResponse(buffer) {
  const headerEnd = buffer.indexOf("\r\n\r\n");
  if (headerEnd === -1) throw new Error("API returned an invalid HTTP response.");
  const headerText = buffer.slice(0, headerEnd).toString("latin1");
  const bodyBuffer = buffer.slice(headerEnd + 4);
  const headerLines = headerText.split("\r\n");
  const statusMatch = headerLines[0].match(/^HTTP\/\d(?:\.\d)?\s+(\d+)/);
  if (!statusMatch) throw new Error(`API returned an invalid status line: ${headerLines[0]}`);
  const headers = {};
  for (const line of headerLines.slice(1)) {
    const index = line.indexOf(":");
    if (index === -1) continue;
    headers[line.slice(0, index).trim().toLowerCase()] = line.slice(index + 1).trim();
  }
  const decodedBody =
    headers["transfer-encoding"]?.toLowerCase().includes("chunked")
      ? decodeChunkedBody(bodyBuffer)
      : bodyBuffer;
  return {
    statusCode: Number(statusMatch[1]),
    headers,
    body: decodedBody.toString("utf8"),
  };
}

function decodeChunkedBody(buffer) {
  const chunks = [];
  let offset = 0;
  while (offset < buffer.length) {
    const lineEnd = buffer.indexOf("\r\n", offset);
    if (lineEnd === -1) break;
    const sizeText = buffer.slice(offset, lineEnd).toString("ascii").split(";")[0].trim();
    const size = Number.parseInt(sizeText, 16);
    if (!Number.isFinite(size)) throw new Error("API returned an invalid chunked response.");
    offset = lineEnd + 2;
    if (size === 0) break;
    chunks.push(buffer.slice(offset, offset + size));
    offset += size + 2;
  }
  return Buffer.concat(chunks);
}

function collectResponse(response, resolve) {
  const chunks = [];
  response.on("data", (chunk) => chunks.push(chunk));
  response.on("end", () => {
    resolve({
      statusCode: response.statusCode || 0,
      headers: response.headers,
      body: Buffer.concat(chunks).toString("utf8"),
    });
  });
}

function writeOutput(outputPath, content) {
  if (!outputPath) {
    process.stdout.write(`${content}\n`);
    return;
  }
  const resolved = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `\uFEFF${content}`, "utf8");
  console.error(`Wrote Gemini output to ${resolved}`);
}

async function main() {
  loadLocalEnv();
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }

  const task = readTask(options);
  const prompt = buildPrompt(task, options.mode);
  const config = resolveConfig(options);

  if (options.dryRun) {
    process.stdout.write(
      JSON.stringify(
        {
          mode: options.mode,
          output: options.output ? path.resolve(options.output) : null,
          apiStyle: config.apiStyle,
          baseUrl: config.baseUrl,
          model: config.model,
          proxy: config.proxy || null,
          hasApiKey: Boolean(config.apiKey),
          prompt,
        },
        null,
        2,
      ),
    );
    process.stdout.write("\n");
    return;
  }

  if (!config.apiKey) {
    fail("Missing GEMINI_DESIGN_API_KEY. Set it in the environment or a .env.local file.", 2);
  }

  const content =
    config.apiStyle === "openai"
      ? await callGeminiOpenAI(config, prompt)
      : await callGeminiNative(config, prompt);
  writeOutput(options.output, content);
}

main().catch((error) => {
  console.error(`Error: ${formatError(error)}`);
  process.exit(1);
});

function formatError(error) {
  const parts = [error.message || String(error)];
  if (Array.isArray(error.errors) && error.errors.length) {
    for (const nested of error.errors) {
      parts.push(`Nested: ${nested.code || ""} ${nested.message || nested}`.trim());
    }
  }
  if (error.cause) {
    const cause = error.cause;
    const causeParts = [cause.code, cause.message].filter(Boolean);
    if (causeParts.length) parts.push(`Cause: ${causeParts.join(" - ")}`);
  }
  return parts.join("\n");
}
