const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
const preview = document.querySelector("#payloadPreview");
const statusNode = document.querySelector("#runtimeStatus");

if (tg) {
  tg.ready();
  tg.expand();
  document.documentElement.style.setProperty("--bg", tg.themeParams.bg_color || "#101014");
  document.documentElement.style.setProperty("--text", tg.themeParams.text_color || "#f4f4f7");
  document.documentElement.style.setProperty("--accent", tg.themeParams.button_color || "#7a5cff");
  statusNode.textContent = "Listo";
} else {
  statusNode.textContent = "Preview";
}

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab, .panel").forEach((node) => node.classList.remove("active"));
    tab.classList.add("active");
    document.querySelector(`#${tab.dataset.tab}`).classList.add("active");
  });
});

document.querySelectorAll("form").forEach((form) => {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const submitter = event.submitter;
    const action = submitter.dataset.actionOverride || form.dataset.action;
    const payload = { version: 1, action, params: readParams(form) };
    const serialized = JSON.stringify(payload);
    if (serialized.length > 4096) {
      renderPreview("Payload demasiado largo.");
      return;
    }
    if (tg) {
      tg.sendData(serialized);
    } else {
      renderPreview(serialized);
    }
  });
});

function readParams(form) {
  const data = new FormData(form);
  const params = Object.fromEntries(data.entries());
  if (params.due_at) {
    params.due_at = new Date(params.due_at).toISOString();
  }
  if (params.since_hours) {
    params.since_hours = Number(params.since_hours);
  }
  Object.keys(params).forEach((key) => {
    if (params[key] === "") {
      delete params[key];
    }
  });
  return params;
}

function renderPreview(value) {
  if (!preview) return;
  preview.textContent = value;
}
