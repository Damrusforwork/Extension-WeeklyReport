import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { callChatCompletion, LLMProvider } from "./llm";
import { fill, t } from "./i18n";
import { uiLang } from "./uiLang";

const PROVIDERS_KEY = "weeklyReport.providers";
const DEFAULT_PROVIDER_KEY = "weeklyReport.defaultProviderId";
const API_KEY_PREFIX = "weeklyReport.provider.";

interface ProviderRecord extends LLMProvider {
  hasKey: boolean;
}

let panel: vscode.WebviewPanel | undefined;

export function openApiProviders(context: vscode.ExtensionContext): void {
  if (panel) {
    panel.reveal(vscode.ViewColumn.One);
    void refresh(context, panel);
    return;
  }

  panel = vscode.window.createWebviewPanel(
    "weeklyReport.apiProviders",
    "Weekly Report API Providers",
    vscode.ViewColumn.One,
    { enableScripts: true },
  );
  panel.onDidDispose(() => {
    panel = undefined;
  });
  panel.webview.onDidReceiveMessage((message: unknown) => handleMessage(context, panel!, message));
  void refresh(context, panel);
}

async function handleMessage(
  context: vscode.ExtensionContext,
  webviewPanel: vscode.WebviewPanel,
  rawMessage: unknown,
): Promise<void> {
  if (!rawMessage || typeof rawMessage !== "object") {
    return;
  }
  const message = rawMessage as { action?: string; id?: string; name?: string; model?: string; baseUrl?: string; apiKey?: string };
  try {
    if (message.action === "add") {
      await addProvider(context, message);
    } else if (message.action === "remove" && message.id) {
      await removeProvider(context, message.id);
    } else if (message.action === "select" && message.id) {
      await setDefaultProvider(context, message.id);
    } else if (message.action === "test" && message.id) {
      await testProvider(context, message.id);
    } else {
      return;
    }
    try {
      await refresh(context, webviewPanel);
    } catch {
      // Ignore render failures; panel keeps its last content.
    }
  } catch (error) {
    void vscode.window.showErrorMessage(fill(t(uiLang(), "apErr"), { e: errorMessage(error) }));
  }
}

async function addProvider(
  context: vscode.ExtensionContext,
  message: { name?: string; model?: string; baseUrl?: string; apiKey?: string },
): Promise<void> {
  const name = message.name?.trim();
  await saveProvider(context, message);
  void vscode.window.showInformationMessage(fill(t(uiLang(), "apAdded"), { x: name ?? "" }));
}

export async function testProvider(context: vscode.ExtensionContext, id: string): Promise<void> {
  const provider = listProviders(context).find((item) => item.id === id);
  if (!provider) {
    throw new Error("Provider not found.");
  }
  const apiKey = await context.secrets.get(`${API_KEY_PREFIX}${id}`) ?? undefined;
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Testing ${provider.name}`, cancellable: false },
    async () => {
      const reply = await callChatCompletion(
        provider,
        apiKey,
        [{ role: "user", content: "Reply with exactly: OK" }],
      );
      void vscode.window.showInformationMessage(`${provider.name}: ${reply.trim().slice(0, 80)}`);
    },
  );
}

export async function pickProvider(context: vscode.ExtensionContext): Promise<LLMProvider | undefined> {
  const providers = await Promise.all(
    listProviders(context).map(async (provider) => ({
      ...provider,
      hasKey: Boolean(await context.secrets.get(`${API_KEY_PREFIX}${provider.id}`)),
    })),
  );
  if (providers.length === 0) {
    return undefined;
  }
  const defaultId = context.globalState.get<string | undefined>(DEFAULT_PROVIDER_KEY);
  const picked = await vscode.window.showQuickPick(
    providers.map((provider) => ({
      label: `${provider.name} · ${provider.model}`,
      description: provider.hasKey ? "" : t(uiLang(), "apNoKeyDesc"),
      id: provider.id,
    })),
    { title: "Select API Provider for Refinement", placeHolder: t(uiLang(), "apPickPlace") },
  );
  if (!picked) {
    return undefined;
  }
  const selected = providers.find((provider) => provider.id === picked.id);
  return (
    selected
    ?? providers.find((provider) => provider.id === defaultId)
    ?? providers[0]
  );
}

export async function providerApiKey(context: vscode.ExtensionContext, provider: LLMProvider): Promise<string | undefined> {
  return context.secrets.get(`${API_KEY_PREFIX}${provider.id}`);
}

// ponytail: auto mode needs no UI — default provider or first one.
export async function defaultProvider(context: vscode.ExtensionContext): Promise<LLMProvider | undefined> {
  const providers = listProviders(context);
  if (providers.length === 0) {
    return undefined;
  }
  const defaultId = context.globalState.get<string | undefined>(DEFAULT_PROVIDER_KEY);
  return providers.find((provider) => provider.id === defaultId) ?? providers[0];
}

export async function saveProvider(
  context: vscode.ExtensionContext,
  fields: { name?: string; model?: string; baseUrl?: string; apiKey?: string },
): Promise<void> {
  const name = fields.name?.trim();
  const model = fields.model?.trim();
  const baseUrl = fields.baseUrl?.trim();
  const apiKey = fields.apiKey?.trim();
  if (!name || !model || !baseUrl) {
    throw new Error("Name, model, and base URL are required. API key is optional.");
  }
  const providers = listProviders(context);
  const id = `provider-${Date.now()}-${randomBytes(3).toString("hex")}`;
  if (apiKey) {
    await context.secrets.store(`${API_KEY_PREFIX}${id}`, apiKey);
  }
  await context.globalState.update(PROVIDERS_KEY, [...providers, { id, name, model, baseUrl }]);
}

export async function setDefaultProvider(context: vscode.ExtensionContext, id: string): Promise<void> {
  await context.globalState.update(DEFAULT_PROVIDER_KEY, id);
}

export async function removeProvider(context: vscode.ExtensionContext, id: string): Promise<void> {
  const providers = listProviders(context).filter((provider) => provider.id !== id);
  await context.globalState.update(PROVIDERS_KEY, providers);
  await context.secrets.delete(`${API_KEY_PREFIX}${id}`);
  if (context.globalState.get<string>(DEFAULT_PROVIDER_KEY) === id) {
    await context.globalState.update(DEFAULT_PROVIDER_KEY, undefined);
  }
}

export function listProviders(context: vscode.ExtensionContext): ProviderRecord[] {
  const stored = context.globalState.get<LLMProvider[]>(PROVIDERS_KEY, []);
  return stored
    .filter((provider) => provider?.id && provider.name && provider.model && provider.baseUrl)
    .map((provider) => ({ ...provider, hasKey: false }));
}

export async function providerState(context: vscode.ExtensionContext): Promise<{
  providers: ProviderRecord[];
  defaultId: string | undefined;
}> {
  const defaultId = context.globalState.get<string | undefined>(DEFAULT_PROVIDER_KEY);
  const providers = await Promise.all(
    listProviders(context).map(async (provider) => ({
      ...provider,
      hasKey: Boolean(await context.secrets.get(`${API_KEY_PREFIX}${provider.id}`)),
    })),
  );
  return { providers, defaultId };
}

async function refresh(context: vscode.ExtensionContext, webviewPanel: vscode.WebviewPanel): Promise<void> {
  const state = await providerState(context);
  webviewPanel.webview.html = renderHtml(webviewPanel.webview, state.providers, state.defaultId);
}

function renderHtml(webview: vscode.Webview, providers: ProviderRecord[], defaultId: string | undefined): string {
  const nonce = randomBytes(16).toString("hex");
  const lang = uiLang();
  const cards = providers.map((provider) => `
    <article class="card${provider.id === defaultId ? " active" : ""}">
      <div class="content">
        <div class="title-row">
          <h2>${escapeHtml(provider.name)}</h2>
          ${provider.id === defaultId ? '<span class="badge">default</span>' : ""}
          ${provider.hasKey ? '<span class="badge secondary">key stored</span>' : '<span class="badge danger">no key</span>'}
        </div>
        <p>${escapeHtml(provider.model)} · ${escapeHtml(provider.baseUrl)}</p>
      </div>
      <div class="actions">
        <button data-action="select" data-id="${escapeHtml(provider.id)}"${provider.id !== defaultId ? "" : " disabled"}>Set default</button>
        <button class="secondary-button" data-action="test" data-id="${escapeHtml(provider.id)}">Test</button>
        <button class="danger-button" data-action="remove" data-id="${escapeHtml(provider.id)}">Remove</button>
      </div>
    </article>`).join("");

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <title>API Providers</title>
  <style>
    body { color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); margin: 0; padding: 28px; }
    main { max-width: 920px; margin: 0 auto; }
    header { display: flex; align-items: center; justify-content: space-between; gap: 18px; margin-bottom: 24px; }
    h1 { font-size: 24px; margin: 0 0 6px; }
    h2 { font-size: 15px; margin: 0; }
    p { color: var(--vscode-descriptionForeground); margin: 0; overflow-wrap: anywhere; }
    .list { display: grid; gap: 12px; }
    .card { display: flex; align-items: center; justify-content: space-between; gap: 18px; padding: 16px; border: 1px solid var(--vscode-widget-border); border-radius: 6px; background: var(--vscode-editorWidget-background); }
    .card.active { border-color: var(--vscode-focusBorder); }
    .content { min-width: 0; }
    .title-row, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
    .title-row { margin-bottom: 7px; }
    .actions { flex-shrink: 0; }
    .badge { color: var(--vscode-badge-foreground); background: var(--vscode-badge-background); border-radius: 10px; font-size: 11px; padding: 2px 8px; }
    .badge.secondary { color: var(--vscode-descriptionForeground); background: var(--vscode-input-background); }
    .badge.danger { color: var(--vscode-errorForeground); }
    input, button { font: inherit; }
    .form { display: grid; gap: 10px; padding: 16px; border: 1px solid var(--vscode-widget-border); border-radius: 6px; margin-bottom: 18px; }
    .form input { color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-widget-border)); border-radius: 2px; padding: 7px 10px; }
    .form input:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
    button { color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 2px; cursor: pointer; padding: 7px 12px; }
    button:hover { background: var(--vscode-button-hoverBackground); }
    button:disabled { cursor: default; opacity: .5; }
    .secondary-button { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
    .secondary-button:hover { background: var(--vscode-button-secondaryHoverBackground); }
    .danger-button { color: var(--vscode-errorForeground); background: transparent; border: 1px solid var(--vscode-errorForeground); }
    @media (max-width: 650px) { body { padding: 18px; } header, .card { align-items: stretch; flex-direction: column; } }
  </style>
</head>
<body>
  <main>
    <header><h1>API Providers</h1><p>${t(lang, "apSub")}</p></header>
    <form class="form" id="form">
      <input id="name" placeholder="${t(lang, "apName")}">
      <input id="model" placeholder="${t(lang, "apModel")}">
      <input id="baseUrl" placeholder="${t(lang, "apBase")}">
        <input id="apiKey" type="password" placeholder="${t(lang, "apKey")}">
      <button type="submit">Add Provider</button>
    </form>
    <section class="list" aria-label="API Providers">${cards || `<div class="empty">${t(lang, "apEmpty")}</div>`}</section>
  </main>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.getElementById('form').addEventListener('submit', (event) => {
      event.preventDefault();
      vscode.postMessage({ action: 'add', name: $('#name').value, model: $('#model').value, baseUrl: $('#baseUrl').value, apiKey: $('#apiKey').value });
    });
    document.querySelector('.list').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-action]');
      if (button && !button.disabled) vscode.postMessage({ action: button.dataset.action, id: button.dataset.id });
    });
    function $(id) { return document.getElementById(id); }
  </script>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}