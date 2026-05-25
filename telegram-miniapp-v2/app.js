const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
const apiOrigin = resolveApiOrigin();
const connectionNode = document.querySelector("[data-connection]");
const expiryNode = document.querySelector("[data-expiry]");
const refreshButton = document.querySelector("[data-refresh]");
const actionCard = document.querySelector("[data-action-card]");
const actionForm = document.querySelector("[data-followup-form]");
const actionStateNode = document.querySelector("[data-action-state]");
const actionFeedbackNode = document.querySelector("[data-action-feedback]");
const panels = new Map([...document.querySelectorAll("[data-panel]")].map((node) => [node.dataset.panel, node]));

const sectionLabels = {
  activity: "Actividad",
  jobs: "Jobs",
  email: "Email",
  repos: "Repos",
  followups: "Agenda",
  approvals: "Aprobaciones",
};

const summaryFields = {
  activity: ["total"],
  jobs: ["total"],
  email: ["total", "important", "needs_reply"],
  repos: ["total", "open_issues", "open_prs"],
  followups: ["total_active", "overdue", "due_today"],
  approvals: ["total", "pending"],
};

const metaFields = {
  activity: ["ref"],
  jobs: ["job_ref", "route_mode"],
  email: ["mail_ref", "thread_ref", "account_alias", "score"],
  repos: ["repo_ref", "alias", "permission", "open_issues", "open_prs"],
  followups: ["followup_id", "source_type", "priority"],
  approvals: ["approval_ref", "job_ref", "action"],
};

const followupTemplate = {
  title: "UAT Mini App V2",
  next_action: "Confirmar respuesta HZTO",
};

const safeErrorCodes = new Set([
  "telegram_init_required",
  "api_origin_required",
  "api_origin_https_required",
  "auth_failed",
  "unauthorized",
  "origin_rejected",
  "invalid_json",
  "not_found",
  "bad_request",
  "method_not_allowed",
  "network_error",
  "server_error",
  "replay",
  "invalid_payload",
  "invalid_request",
]);

if (tg) {
  tg.ready();
  tg.expand();
  applyTelegramTheme(tg.themeParams || {});
}

document.querySelectorAll("[data-section]").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll("[data-section], [data-panel]").forEach((node) => node.classList.remove("active"));
    tab.classList.add("active");
    panels.get(tab.dataset.section)?.classList.add("active");
  });
});

refreshButton.addEventListener("click", () => {
  loadDashboard();
});

actionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  submitFollowup();
});

if (canUseAuthenticatedApi()) {
  setActionEnabled(false);
  loadDashboard();
} else {
  setStatus("Vista previa", "--");
  setActionEnabled(false);
  renderPreview();
}

async function loadDashboard() {
  setStatus("Conectando", "--");
  try {
    const initData = getInitData();
    const bootstrap = await postJson("/telegram-miniapp/bootstrap", { initData });
    const dashboard = await postJson("/telegram-miniapp/dashboard", { initData });
    setStatus("Autorizado", formatExpiry(bootstrap.auth));
    setActionEnabled(true);
    renderDashboard(dashboard.dashboard);
  } catch (error) {
    setStatus("Bloqueado", "--");
    setActionEnabled(false);
    renderError(error);
  }
}

function getInitData() {
  if (!tg || !tg.initData) {
    throw new Error("telegram_init_required");
  }
  return tg.initData;
}

async function postJson(path, payload) {
  if (!apiOrigin) {
    throw new Error("api_origin_required");
  }
  const response = await fetch(`${apiOrigin}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  let decoded = {};
  try {
    decoded = await response.json();
  } catch {
    throw new Error("invalid_json");
  }
  if (!response.ok || decoded.ok === false) {
    throw new Error(safeErrorCode(decoded.error, response.status));
  }
  return decoded;
}

async function postAction(payload) {
  if (!apiOrigin) {
    throw new Error("api_origin_required");
  }
  const response = await fetch(`${apiOrigin}/telegram-miniapp/action`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-idempotency-key": createRequestId(),
    },
    body: JSON.stringify({ initData: getInitData(), payload }),
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  let decoded = {};
  try {
    decoded = await response.json();
  } catch {
    throw new Error("invalid_json");
  }
  if (!response.ok || decoded.ok === false) {
    throw new Error(safeErrorCode(decoded.error, response.status));
  }
  return decoded;
}

async function submitFollowup() {
  if (!canUseAuthenticatedApi()) {
    setActionFeedback("Abre HZTO desde Telegram para crear recordatorios.");
    return;
  }
  const payload = followupPayload();
  if (!payload) return;
  setActionEnabled(false);
  setActionState("Enviando");
  setActionFeedback("");
  try {
    const response = await postAction(payload);
    setActionState("Creado");
    setActionFeedback(actionResultMessage(response.result));
    actionForm.reset();
    await loadDashboard();
  } catch (error) {
    const code = safeErrorCode(error.message, 0);
    setActionState("Bloqueado");
    setActionFeedback(actionErrorMessage(code));
  } finally {
    setActionEnabled(canUseAuthenticatedApi());
  }
}

function followupPayload() {
  const data = new FormData(actionForm);
  const dueAt = safeDueAt(data.get("due_at"));
  if (!dueAt) {
    setActionFeedback("Selecciona una fecha valida.");
    return null;
  }
  return {
    version: 1,
    action: "followups.add",
    params: {
      title: followupTemplate.title,
      next_action: followupTemplate.next_action,
      due_at: dueAt,
    },
  };
}

function renderDashboard(dashboard) {
  const sections = dashboard && dashboard.sections ? dashboard.sections : {};
  Object.keys(sectionLabels).forEach((name) => {
    renderSection(name, sections[name] || { status: "empty", summary: {}, items: [] });
  });
}

function renderSection(name, section) {
  const panel = panels.get(name);
  if (!panel) return;
  replaceChildren(panel, renderSummary(name, section.summary || {}));
  const items = Array.isArray(section.items) ? section.items : [];
  if (!items.length) {
    panel.appendChild(emptyNode(section.status || "empty"));
    return;
  }
  items.forEach((item) => panel.appendChild(renderRow(name, item)));
}

function renderSummary(sectionName, summary) {
  const node = document.createElement("div");
  node.className = "summary";
  (summaryFields[sectionName] || []).forEach((key) => {
    const value = summary[key];
    if (value === undefined || value === "") return;
    if (value && typeof value === "object") return;
    const item = document.createElement("span");
    item.textContent = `${key}: ${String(value)}`;
    node.appendChild(item);
  });
  return node;
}

function renderRow(sectionName, item) {
  const row = document.createElement("article");
  row.className = "row";
  const head = document.createElement("div");
  head.className = "row-head";
  const title = document.createElement("p");
  title.className = "row-title";
  title.textContent = rowTitle(sectionName, item);
  const time = document.createElement("span");
  time.className = "row-time";
  time.textContent = item.at || item.updated_at || item.due_at || item.created_at || "";
  head.append(title, time);
  row.appendChild(head);
  row.appendChild(renderMeta(sectionName, item));
  row.appendChild(renderFlags(item.flags || item.reasons || []));
  return row;
}

function rowTitle(sectionName, item) {
  if (sectionName === "activity") return `${item.kind || "event"} / ${item.status || "unknown"}`;
  if (sectionName === "email") return `${item.account_alias || "mail"} / ${item.status || "unknown"}`;
  if (sectionName === "repos") return `${item.alias || "repo"} / ${item.status || "unknown"}`;
  if (sectionName === "approvals") return `${item.action || "approval"} / ${item.status || "unknown"}`;
  return `${sectionLabels[sectionName] || sectionName} / ${item.status || "unknown"}`;
}

function renderMeta(sectionName, item) {
  const node = document.createElement("div");
  node.className = "meta";
  (metaFields[sectionName] || []).forEach((key) => {
    if (item[key] === undefined || item[key] === "") return;
    const value = document.createElement("span");
    value.textContent = `${key}: ${String(item[key])}`;
    node.appendChild(value);
  });
  return node;
}

function renderFlags(flags) {
  const node = document.createElement("div");
  node.className = "flags";
  const safeFlags = Array.isArray(flags) ? flags : [];
  safeFlags.slice(0, 8).forEach((flag) => {
    const item = document.createElement("span");
    item.className = "flag";
    item.textContent = String(flag);
    node.appendChild(item);
  });
  return node;
}

function renderError(error) {
  panels.forEach((panel) => replaceChildren(panel, errorNode(safeErrorCode(error.message, 0))));
}

function renderPreview() {
  panels.forEach((panel) => replaceChildren(panel, previewNode()));
}

function emptyNode(status) {
  const node = document.createElement("div");
  node.className = "empty";
  node.textContent = status === "empty" ? "Sin registros" : String(status);
  return node;
}

function errorNode(message) {
  const node = document.createElement("div");
  node.className = "error";
  node.textContent = errorMessage(message);
  return node;
}

function previewNode() {
  const node = document.createElement("div");
  node.className = "empty";
  node.textContent = "Abre HZTO desde Telegram Mini App para cargar el dashboard.";
  return node;
}

function setStatus(connection, expiry) {
  connectionNode.textContent = connection;
  expiryNode.textContent = expiry;
}

function setActionEnabled(enabled) {
  actionCard.classList.toggle("disabled", !enabled);
  [...actionForm.elements].forEach((element) => {
    element.disabled = !enabled;
  });
  if (!enabled) setActionState("Vista previa");
  if (enabled && actionStateNode.textContent === "Vista previa") setActionState("Lista");
}

function setActionState(value) {
  actionStateNode.textContent = value;
}

function setActionFeedback(value) {
  actionFeedbackNode.textContent = value;
}

function formatExpiry(auth) {
  if (!auth || typeof auth.expires_in_seconds !== "number") return "--";
  return `${auth.expires_in_seconds}s`;
}

function replaceChildren(node, ...children) {
  while (node.firstChild) node.removeChild(node.firstChild);
  node.append(...children);
}

function resolveApiOrigin() {
  const configured = document.querySelector('meta[name="hzto-api-origin"]')?.content.trim();
  const origin = configured || window.location.origin;
  if (!origin || origin === "null") return "";
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return "";
  }
  if (parsed.protocol !== "https:") return "";
  if (!configured && isStaticPreviewOrigin(parsed)) return "";
  return parsed.origin;
}

function isStaticPreviewOrigin(parsed) {
  const hostname = parsed.hostname.toLowerCase();
  return hostname === "github.io" || hostname.endsWith(".github.io");
}

function applyTelegramTheme(theme) {
  const root = document.documentElement;
  setThemeColor(root, "--bg", theme.bg_color);
  setThemeColor(root, "--text", theme.text_color);
  setThemeColor(root, "--accent", theme.button_color);
}

function setThemeColor(root, name, value) {
  if (typeof value === "string" && /^#[0-9a-fA-F]{3,8}$/.test(value)) {
    root.style.setProperty(name, value);
  }
}

function canUseAuthenticatedApi() {
  return Boolean(apiOrigin && tg && tg.initData);
}

function createRequestId() {
  const bytes = new Uint8Array(16);
  if (!window.crypto || !window.crypto.getRandomValues) {
    throw new Error("bad_request");
  }
  window.crypto.getRandomValues(bytes);
  return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function safeDueAt(value) {
  if (typeof value !== "string") return "";
  const cleaned = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(cleaned)) return "";
  const parsed = new Date(`${cleaned}:00Z`);
  if (Number.isNaN(parsed.getTime())) return "";
  return cleaned;
}

function safeErrorCode(raw, status) {
  const value = String(raw || "");
  if (safeErrorCodes.has(value)) return value;
  if (status === 401 || status === 403) return "auth_failed";
  if (status === 404) return "not_found";
  if (status >= 500) return "server_error";
  if (status >= 400) return "bad_request";
  return "network_error";
}

function errorMessage(code) {
  if (code === "telegram_init_required" || code === "auth_failed" || code === "unauthorized") {
    return "Sesion no autorizada. Cierra y vuelve a abrir la Mini App.";
  }
  if (code === "api_origin_required" || code === "api_origin_https_required") {
    return "Origen HZTO no disponible. Abre la Mini App desde HTTPS.";
  }
  if (code === "origin_rejected") {
    return "Origen no autorizado para HZTO.";
  }
  return "No se pudo cargar el dashboard. Intenta reabrir la Mini App.";
}

function actionErrorMessage(code) {
  if (code === "replay") {
    return "Accion ya procesada. No se reintentara automaticamente.";
  }
  if (code === "invalid_payload" || code === "invalid_request") {
    return "La accion fue rechazada por seguridad.";
  }
  return errorMessage(code);
}

function actionResultMessage(result) {
  if (result && result.status === "followup_created") return "Recordatorio creado.";
  return "Accion recibida.";
}
