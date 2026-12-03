import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { escapeHtml, validateStyleGuideFile } from "./core";
import { fill, t } from "./i18n";
import { uiLang } from "./uiLang";

interface StoredStyleGuide {
  id: string;
  name: string;
  path: string;
}

interface StyleGuideView extends StoredStyleGuide {
  active: boolean;
  bundled: boolean;
  exists: boolean;
}

const GUIDES_KEY = "weeklyReport.styleGuides";
const ACTIVE_GUIDE_KEY = "weeklyReport.activeStyleGuideId";
const DEFAULT_GUIDE_ID = "bundled-default";
const REMOVED_BUNDLED_KEY = "weeklyReport.bundledGuideRemoved";

let managerPanel: vscode.WebviewPanel | undefined;

export function openStyleGuideManager(context: vscode.ExtensionContext): void {
  if (managerPanel) {
    managerPanel.reveal(vscode.ViewColumn.One);
    void refreshManager(context, managerPanel);
    return;
  }

  const panel = vscode.window.createWebviewPanel(
    "weeklyReport.styleGuideManager",
    "Weekly Report Manager",
    vscode.ViewColumn.One,
    { enableScripts: true },
  );
  managerPanel = panel;
  panel.onDidDispose(() => {
    managerPanel = undefined;
  });
  panel.webview.onDidReceiveMessage((message: unknown) => handleMessage(context, panel, message));
  void refreshManager(context, panel);
}

async function handleMessage(
  context: vscode.ExtensionContext,
  panel: vscode.WebviewPanel,
  rawMessage: unknown,
): Promise<void> {
  if (!rawMessage || typeof rawMessage !== "object") {
    return;
  }
  const message = rawMessage as { action?: string; id?: string };
  try {
    if (message.action === "add") {
      await addStyleGuides(context);
    } else if (message.action === "select" && message.id) {
      await selectStyleGuide(context, message.id);
    } else if (message.action === "open" && message.id) {
      await openStyleGuide(context, message.id);
    } else if (message.action === "remove" && message.id) {
      await removeStyleGuide(context, message.id);
    } else {
      return;
    }
    try {
      await refreshManager(context, panel);
    } catch {
      // Panel keeps its last content if rendering fails.
    }
  } catch (error) {
    void vscode.window.showErrorMessage(fill(t(uiLang(), "mErr"), { e: errorMessage(error) }));
  }
}

export async function addStyleGuides(context: vscode.ExtensionContext): Promise<void> {
  const selected = await vscode.window.showOpenDialog({
    canSelectFiles: true,
    canSelectFolders: false,
    canSelectMany: true,
    filters: { "Markdown Report Guide": ["md"] },
    openLabel: "Add Report Guide",
    title: "Add Weekly Report Guide",
  });
  if (!selected) {
    return;
  }

  const guides = storedGuides(context);
  const knownPaths = new Set(guides.map((guide) => canonicalPath(guide.path)));
  let added = 0;
  for (const uri of selected) {
    const stat = await fs.stat(uri.fsPath);
    const errors = validateStyleGuideFile(uri.fsPath, stat.size);
    if (errors.length > 0) {
      void vscode.window.showWarningMessage(`${path.basename(uri.fsPath)}: ${errors.join(" ")}`);
      continue;
    }
    const canonical = canonicalPath(uri.fsPath);
    if (knownPaths.has(canonical)) {
      continue;
    }
    guides.push({
      id: `custom-${Date.now()}-${added}`,
      name: path.basename(uri.fsPath, path.extname(uri.fsPath)),
      path: path.resolve(uri.fsPath),
    });
    knownPaths.add(canonical);
    added += 1;
  }
  if (added > 0) {
    await context.globalState.update(GUIDES_KEY, guides);
    void vscode.window.showInformationMessage(fill(t(uiLang(), "mAdded"), { n: added }));
  }
}

async function selectStyleGuide(context: vscode.ExtensionContext, id: string): Promise<void> {
  const guide = await findGuide(context, id);
  if (!guide) {
    throw new Error("Report Guide was not found.");
  }
  await fs.access(guide.path);
  await context.globalState.update(ACTIVE_GUIDE_KEY, id);
}

async function openStyleGuide(context: vscode.ExtensionContext, id: string): Promise<void> {
  const guide = await findGuide(context, id);
  if (!guide) {
    throw new Error("Report Guide was not found.");
  }
  const document = await vscode.workspace.openTextDocument(guide.path);
  await vscode.window.showTextDocument(document, { preview: false });
}

async function removeStyleGuide(context: vscode.ExtensionContext, id: string): Promise<void> {
  if (id === DEFAULT_GUIDE_ID) {
    // Bundled guide can be removed too; re-add it manually with the add button.
    await context.globalState.update(REMOVED_BUNDLED_KEY, true);
  } else {
    const guides = storedGuides(context);
    await context.globalState.update(GUIDES_KEY, guides.filter((guide) => guide.id !== id));
  }
  if (context.globalState.get<string | undefined>(ACTIVE_GUIDE_KEY) === id) {
    await context.globalState.update(ACTIVE_GUIDE_KEY, undefined);
  }
}

async function findGuide(context: vscode.ExtensionContext, id: string): Promise<StoredStyleGuide | undefined> {
  return (await guideViews(context)).find((guide) => guide.id === id);
}

async function guideViews(context: vscode.ExtensionContext): Promise<StyleGuideView[]> {
  const activeId = context.globalState.get<string | undefined>(ACTIVE_GUIDE_KEY);
  const guides = await listGuideRecords(context);
  return Promise.all(guides.map(async (guide) => ({
    ...guide,
    active: guide.id === activeId,
    exists: await fileExists(guide.path),
  })));
}

function storedGuides(context: vscode.ExtensionContext): StoredStyleGuide[] {
  return context.globalState.get<StoredStyleGuide[]>(GUIDES_KEY, []).filter((guide) =>
    typeof guide?.id === "string" && typeof guide.name === "string" && typeof guide.path === "string"
  );
}

function defaultGuide(context: vscode.ExtensionContext): StoredStyleGuide {
  return {
    id: DEFAULT_GUIDE_ID,
    name: "Report Guide (Default)",
    path: vscode.Uri.joinPath(context.extensionUri, "assets", "STYLE_GUIDE_Weekly_Report.md").fsPath,
  };
}

export async function getActiveGuideName(context: vscode.ExtensionContext): Promise<string> {
  const activeId = context.globalState.get<string | undefined>(ACTIVE_GUIDE_KEY);
  const guides = await guideViews(context);
  return guides.find((guide) => guide.id === activeId)?.name ?? t(uiLang(), "mNone");
}

export async function listGuideRecords(context: vscode.ExtensionContext): Promise<Array<StoredStyleGuide & { bundled: boolean }>> {
  const records: Array<StoredStyleGuide & { bundled: boolean }> = storedGuides(context).map((guide) => ({
    ...guide,
    bundled: false,
  }));
  const removed = context.globalState.get<boolean>(REMOVED_BUNDLED_KEY, false);
  if (!removed && await fileExists(defaultGuide(context).path)) {
    records.unshift({ ...defaultGuide(context), bundled: true });
  }
  return records;
}

export async function restoreBundledGuide(context: vscode.ExtensionContext): Promise<void> {
  await context.globalState.update(REMOVED_BUNDLED_KEY, false);
}

export async function removeGuideRecord(context: vscode.ExtensionContext, id: string): Promise<void> {
  await removeStyleGuide(context, id);
}

async function refreshManager(context: vscode.ExtensionContext, panel: vscode.WebviewPanel): Promise<void> {
  panel.webview.html = renderManagerHtml(panel.webview, await guideViews(context));
}

function renderManagerHtml(webview: vscode.Webview, guides: StyleGuideView[]): string {
  const nonce = randomBytes(16).toString("hex");
  const lang = uiLang();
  const cards = guides.map((guide) => `
    <article class="card${guide.active ? " active" : ""}">
      <div class="content">
        <div class="title-row">
          <h2>${escapeHtml(guide.name)}</h2>
          ${guide.active ? `<span class="badge">${t(lang, "mActive")}</span>` : ""}
          ${guide.bundled ? `<span class="badge secondary">${t(lang, "mBundled")}</span>` : ""}
          ${guide.exists ? "" : `<span class="badge danger">${t(lang, "mMissing")}</span>`}
        </div>
        <p>${escapeHtml(guide.path)}</p>
      </div>
      <div class="actions">
        <button data-action="select" data-id="${escapeHtml(guide.id)}"${guide.active || !guide.exists ? " disabled" : ""}>${t(lang, "mSelect")}</button>
        <button class="secondary-button" data-action="open" data-id="${escapeHtml(guide.id)}"${guide.exists ? "" : " disabled"}>${t(lang, "mOpen")}</button>
        <button class="danger-button" data-action="remove" data-id="${escapeHtml(guide.id)}">${t(lang, "mRemove")}</button>
      </div>
    </article>`).join("");

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <title>Weekly Report Manager</title>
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
    button { color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 2px; cursor: pointer; padding: 7px 12px; }
    button:hover { background: var(--vscode-button-hoverBackground); }
    button:disabled { cursor: default; opacity: .5; }
    .secondary-button { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
    .secondary-button:hover { background: var(--vscode-button-secondaryHoverBackground); }
    .danger-button { color: var(--vscode-errorForeground); background: transparent; border: 1px solid var(--vscode-errorForeground); }
    footer { color: var(--vscode-descriptionForeground); margin-top: 18px; }
    @media (max-width: 700px) { body { padding: 18px; } header, .card { align-items: stretch; flex-direction: column; } }
  </style>
</head>
<body>
  <main>
    <header>
      <div><h1>Weekly Report Manager</h1><p>${t(lang, "mSub")}</p></div>
      <button id="add">${t(lang, "mAdd")}</button>
    </header>
    <section class="list" aria-label="Report Guides">${cards}</section>
    <footer>${t(lang, "mFoot")}</footer>
  </main>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.getElementById('add').addEventListener('click', () => vscode.postMessage({ action: 'add' }));
    document.querySelector('.list').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-action]');
      if (button && !button.disabled) vscode.postMessage({ action: button.dataset.action, id: button.dataset.id });
    });
  </script>
</body>
</html>`;
}

function canonicalPath(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    return (await fs.stat(filePath)).isFile();
  } catch {
    return false;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
