import { randomBytes } from "node:crypto";
import path from "node:path";
import * as vscode from "vscode";
import { escapeHtml, findGitRepositories, mergeRepositoryPaths } from "./core";
import { fill, t } from "./i18n";
import { uiLang } from "./uiLang";

interface RepositoryChoice {
  path: string;
  selected: boolean;
}

interface PickerSession {
  panel: vscode.WebviewPanel;
  repositories: RepositoryChoice[];
  maxDepth: number;
  outputFolder: string;
  busy: boolean;
  generate: (repositories: string[], outputFolder?: string) => Promise<void>;
}

let session: PickerSession | undefined;

export function openProjectPicker(
  maxDepth: number,
  outputFolder: string,
  generate: (repositories: string[], outputFolder?: string) => Promise<void>,
): void {
  if (session) {
    session.maxDepth = maxDepth;
    session.outputFolder = outputFolder;
    session.generate = generate;
    session.panel.reveal(vscode.ViewColumn.One);
    return;
  }

  const panel = vscode.window.createWebviewPanel(
    "weeklyReport.projectPicker",
    "Weekly Report Projects",
    vscode.ViewColumn.One,
    { enableScripts: true },
  );
  const current: PickerSession = { panel, repositories: [], maxDepth, outputFolder, busy: false, generate };
  session = current;
  panel.onDidDispose(() => {
    if (session === current) {
      session = undefined;
    }
  });
  panel.webview.onDidReceiveMessage((message: unknown) => handleMessage(current, message));
  refresh(current);
}

async function handleMessage(current: PickerSession, rawMessage: unknown): Promise<void> {
  if (session !== current || current.busy || !rawMessage || typeof rawMessage !== "object") {
    return;
  }
  const message = rawMessage as { action?: string; path?: string; selected?: boolean };
  try {
    if (message.action === "add") {
      await addFolders(current);
    } else if (message.action === "toggle" && typeof message.path === "string") {
      const repository = current.repositories.find((item) => item.path === message.path);
      if (repository) {
        repository.selected = message.selected === true;
        refresh(current);
      }
    } else if (message.action === "remove" && typeof message.path === "string") {
      current.repositories = current.repositories.filter((item) => item.path !== message.path);
      refresh(current);
    } else if (message.action === "selectAll") {
      current.repositories.forEach((item) => { item.selected = true; });
      refresh(current);
    } else if (message.action === "clear") {
      current.repositories = [];
      refresh(current);
    } else if (message.action === "generate") {
      await generateReport(current);
    }
  } catch (error) {
    void vscode.window.showErrorMessage(fill(t(uiLang(), "ppErr"), { e: errorMessage(error) }));
  }
}

async function addFolders(current: PickerSession): Promise<void> {
  const selected = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: true,
    openLabel: t(uiLang(), "ppAddLabel"),
    title: t(uiLang(), "ppAddTitle"),
  });
  if (!selected || selected.length === 0) {
    return;
  }

  current.busy = true;
  refresh(current);
  try {
    const discovered = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: "Weekly Report: Finding Git projects",
        cancellable: false,
      },
      () => findGitRepositories(selected.map((uri) => uri.fsPath), current.maxDepth),
    );
    const previous = new Map(current.repositories.map((item) => [canonicalPath(item.path), item.selected]));
    current.repositories = mergeRepositoryPaths(
      current.repositories.map((item) => item.path),
      discovered.repositories,
    ).map((repositoryPath) => ({
      path: repositoryPath,
      selected: previous.get(canonicalPath(repositoryPath)) ?? true,
    }));

    if (discovered.repositories.length === 0) {
      void vscode.window.showInformationMessage(t(uiLang(), "ppNoRepo"));
    }
    if (discovered.warnings.length > 0) {
      void vscode.window.showWarningMessage(
        fill(t(uiLang(), "ppWarns"), { n: discovered.warnings.length }),
      );
    }
  } finally {
    current.busy = false;
    if (session === current) {
      refresh(current);
    }
  }
}

async function generateReport(current: PickerSession): Promise<void> {
  const repositories = current.repositories.filter((item) => item.selected).map((item) => item.path);
  if (repositories.length === 0) {
    void vscode.window.showWarningMessage(t(uiLang(), "ppNeedSel"));
    return;
  }

  // Output folder already configured in settings: use it directly, skip the dialog.
  if (current.outputFolder.trim()) {
    current.panel.dispose();
    await current.generate(repositories, undefined);
    return;
  }

  const outputFolder = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: "Save Weekly Report Here",
    title: t(uiLang(), "ppOutTitle"),
  });
  if (!outputFolder || outputFolder.length === 0) {
    return;
  }

  current.panel.dispose();
  await current.generate(repositories, outputFolder[0].fsPath);
}

function refresh(current: PickerSession): void {
  current.panel.webview.html = renderHtml(current.panel.webview, current.repositories, current.busy);
}

function renderHtml(webview: vscode.Webview, repositories: RepositoryChoice[], busy: boolean): string {
  const nonce = randomBytes(16).toString("hex");
  const lang = uiLang();
  const selectedCount = repositories.filter((item) => item.selected).length;
  const rows = repositories.length === 0
    ? `<div class="empty"><strong>${t(lang, "ppEmpty")}</strong><p>${t(lang, "ppEmptyHint")}</p></div>`
    : repositories.map((repository) => `
      <article class="project">
        <label>
          <input type="checkbox" data-path="${escapeHtml(repository.path)}"${repository.selected ? " checked" : ""}>
          <span><strong>${escapeHtml(path.basename(repository.path))}</strong><small>${escapeHtml(repository.path)}</small></span>
        </label>
        <button class="remove" data-action="remove" data-path="${escapeHtml(repository.path)}" title="${t(lang, "ppRemove")}">${t(lang, "ppRemove")}</button>
      </article>`).join("");

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <title>Weekly Report Projects</title>
  <style>
    body { color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); margin: 0; padding: 28px; }
    main { max-width: 920px; margin: 0 auto; }
    header, footer { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
    header { margin-bottom: 22px; }
    h1 { font-size: 24px; margin: 0 0 6px; }
    p { color: var(--vscode-descriptionForeground); margin: 0; }
    .list { display: grid; gap: 10px; }
    .project { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 16px; border: 1px solid var(--vscode-widget-border); border-radius: 6px; background: var(--vscode-editorWidget-background); }
    label { display: flex; align-items: center; gap: 12px; min-width: 0; cursor: pointer; }
    input { width: 18px; height: 18px; flex: 0 0 auto; }
    label span { min-width: 0; }
    strong, small { display: block; }
    small { color: var(--vscode-descriptionForeground); margin-top: 4px; overflow-wrap: anywhere; }
    button { color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 2px; cursor: pointer; padding: 7px 12px; }
    button:hover { background: var(--vscode-button-hoverBackground); }
    button:disabled { cursor: default; opacity: .5; }
    .secondary { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
    .secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
    .remove { color: var(--vscode-errorForeground); background: transparent; border: 1px solid var(--vscode-errorForeground); flex: 0 0 auto; }
    .empty { border: 1px dashed var(--vscode-widget-border); border-radius: 6px; padding: 40px 20px; text-align: center; }
    .empty p { margin-top: 8px; }
    footer { border-top: 1px solid var(--vscode-widget-border); margin-top: 22px; padding-top: 18px; }
    .footer-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    @media (max-width: 650px) { body { padding: 18px; } header, footer, .project { align-items: stretch; flex-direction: column; } .remove { align-self: flex-start; } }
  </style>
</head>
<body>
  <main>
    <header>
      <div><h1>${t(lang, "ppTitle")}</h1><p>${t(lang, "ppSub")}</p></div>
      <button data-action="add"${busy ? " disabled" : ""}>${busy ? t(lang, "ppSearching") : "Add Folder"}</button>
    </header>
    <section class="list" aria-label="Git projects">${rows}</section>
    <footer>
      <span>${fill(t(lang, "ppSelected"), { s: selectedCount, t: repositories.length })}</span>
      <div class="footer-actions">
        <button class="secondary" data-action="selectAll"${repositories.length === 0 || busy ? " disabled" : ""}>Select All</button>
        <button class="secondary" data-action="clear"${repositories.length === 0 || busy ? " disabled" : ""}>Clear</button>
        <button data-action="generate"${selectedCount === 0 || busy ? " disabled" : ""}>Generate Report</button>
      </div>
    </footer>
  </main>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('button[data-action]') : null;
      if (button && !button.disabled) vscode.postMessage({ action: button.dataset.action, path: button.dataset.path });
    });
    document.querySelector('.list').addEventListener('change', (event) => {
      const input = event.target instanceof Element ? event.target.closest('input[type="checkbox"]') : null;
      if (input) vscode.postMessage({ action: 'toggle', path: input.dataset.path, selected: input.checked });
    });
  </script>
</body>
</html>`;
}

function canonicalPath(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
