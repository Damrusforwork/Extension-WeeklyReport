import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { providerState, removeProvider, saveProvider, setDefaultProvider, testProvider } from "./apiProviders";
import { escapeHtml, migratedSetting } from "./core";
import { fill, resolveUILanguage, t, UILanguage } from "./i18n";
import { uiLang } from "./uiLang";
import { collectReportFiles, listScanFolders, pickFoldersPaths, resolveOutputFolder, workspaceFolderPath } from "./folders";
import { addStyleGuides, listGuideRecords, removeGuideRecord } from "./manager";

interface GuideDraft {
  id: string;
  name: string;
  bundled: boolean;
}

interface ProviderDraft {
  id: string;
  name: string;
  model: string;
  baseUrl: string;
  hasKey: boolean;
  apiKey: string;
  isNew: boolean;
}

interface DraftState {
  scanFolders: string[];
  guides: GuideDraft[];
  activeGuideId: string | undefined;
  styleGuideEnabled: boolean;
  providers: ProviderDraft[];
  defaultProviderId: string | undefined;
  generateHtml: boolean;
  generateMd: boolean;
  generatePrompt: boolean;
  generatePdf: boolean;
  generateJson: boolean;
  generateCsv: boolean;
  autoDate: boolean;
  htmlFileName: string;
  mdFileName: string;
  pdfFileName: string;
  jsonFileName: string;
  csvFileName: string;
  outputFolder: string;
  startDate: string;
  endDate: string;
}

export class SetupViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "weeklyReport.setup";
  private view: vscode.WebviewView | undefined;
  private activeTab: "home" | "settings" = "home";
  private draft: DraftState;
  private dirty = false;
  private savedProviderIds: string[] = [];

  constructor(private readonly context: vscode.ExtensionContext) {
    this.draft = this.emptyDraft();
  }

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.onDidReceiveMessage((message: unknown) => this.handleMessage(webviewView, message));
    void (async () => {
      await this.loadDraft();
      await this.render(webviewView);
    })();
  }

  public async refresh(): Promise<void> {
    if (this.view) {
      await this.loadDraft();
      await this.render(this.view);
    }
  }

  private emptyDraft(): DraftState {
    return {
      scanFolders: [],
      guides: [],
      activeGuideId: undefined,
      styleGuideEnabled: true,
      providers: [],
      defaultProviderId: undefined,
      generateHtml: true,
      generateMd: true,
      generatePrompt: true,
      generatePdf: false,
      generateJson: false,
      generateCsv: false,
      autoDate: true,
      htmlFileName: "weekly_report",
      mdFileName: "weekly_summary",
      pdfFileName: "weekly_report",
      jsonFileName: "weekly_report_data",
      csvFileName: "weekly_report_data",
      outputFolder: "",
      startDate: "",
      endDate: "",
    };
  }

  private async currentRealState(): Promise<{
    scanFolders: string[];
    workspace: string | undefined;
    guides: GuideDraft[];
    activeGuideId: string | undefined;
    styleGuideEnabled: boolean;
    providers: ProviderDraft[];
    defaultProviderId: string | undefined;
    generateHtml: boolean;
    generateMd: boolean;
    generatePrompt: boolean;
    generatePdf: boolean;
    generateJson: boolean;
    generateCsv: boolean;
    autoDate: boolean;
    htmlFileName: string;
    mdFileName: string;
    pdfFileName: string;
    jsonFileName: string;
    csvFileName: string;
    outputFolder: string;
    startDate: string;
    endDate: string;
    configuration: vscode.WorkspaceConfiguration;
  }> {
    const scanFolders = listScanFolders();
    const configuration = vscode.workspace.getConfiguration("weeklyReport");
    const guides = (await listGuideRecords(this.context)).map((guide) => ({
      id: guide.id,
      name: guide.name,
      bundled: guide.bundled,
    }));
    const provider = await providerState(this.context);
    const providers: ProviderDraft[] = provider.providers.map((item) => ({
      id: item.id,
      name: item.name,
      model: item.model,
      baseUrl: item.baseUrl,
      hasKey: item.hasKey,
      apiKey: "",
      isNew: false,
    }));
    return {
      scanFolders,
      workspace: workspaceFolderPath(),
      guides,
      activeGuideId: this.context.globalState.get<string | undefined>("weeklyReport.activeStyleGuideId"),
      styleGuideEnabled: this.context.globalState.get<boolean>("weeklyReport.styleGuideEnabled", true),
      providers,
      defaultProviderId: this.context.globalState.get<string | undefined>("weeklyReport.defaultProviderId"),
      generateHtml: migratedSetting(configuration, "output.generateHtml", "generateHtml", true),
      generateMd: migratedSetting(configuration, "output.generateMd", "generateMd", true),
      generatePrompt: migratedSetting(configuration, "output.generatePrompt", "generatePrompt", true),
      generatePdf: migratedSetting(configuration, "output.generatePdf", "generatePdf", false),
      generateJson: configuration.get<boolean>("output.generateJson", false),
      generateCsv: configuration.get<boolean>("output.generateCsv", false),
      autoDate: configuration.get<boolean>("output.autoDate", true),
      htmlFileName: migratedSetting(configuration, "output.htmlFileName", "htmlFileName", "weekly_report"),
      mdFileName: migratedSetting(configuration, "output.mdFileName", "mdFileName", "weekly_summary"),
      pdfFileName: migratedSetting(configuration, "output.pdfFileName", "pdfFileName", "weekly_report"),
      jsonFileName: configuration.get<string>("output.jsonFileName", "weekly_report_data"),
      csvFileName: configuration.get<string>("output.csvFileName", "weekly_report_data"),
      outputFolder: migratedSetting(configuration, "output.folder", "outputFolder", ""),
      startDate: migratedSetting(configuration, "period.startDate", "startDate", ""),
      endDate: migratedSetting(configuration, "period.endDate", "endDate", ""),
      configuration,
    };
  }

  private async loadDraft(): Promise<void> {
    const real = await this.currentRealState();
    this.draft.scanFolders = real.scanFolders;
    this.draft.guides = real.guides;
    this.draft.activeGuideId = real.activeGuideId;
    this.draft.styleGuideEnabled = real.styleGuideEnabled;
    this.draft.providers = real.providers;
    this.draft.defaultProviderId = real.defaultProviderId;
    this.draft.generateHtml = real.generateHtml;
    this.draft.generateMd = real.generateMd;
    this.draft.generatePrompt = real.generatePrompt;
    this.draft.generatePdf = real.generatePdf;
    this.draft.generateJson = real.generateJson;
    this.draft.generateCsv = real.generateCsv;
    this.draft.autoDate = real.autoDate;
    this.draft.htmlFileName = real.htmlFileName;
    this.draft.mdFileName = real.mdFileName;
    this.draft.pdfFileName = real.pdfFileName;
    this.draft.jsonFileName = real.jsonFileName;
    this.draft.csvFileName = real.csvFileName;
    this.draft.outputFolder = real.outputFolder;
    this.draft.startDate = real.startDate;
    this.draft.endDate = real.endDate;
    this.savedProviderIds = real.providers.map((p) => p.id);
    this.dirty = false;
  }

  private async render(webviewView: vscode.WebviewView): Promise<void> {
    try {
      const real = await this.currentRealState();
      const effective = this.draft.scanFolders.length > 0 ? this.draft.scanFolders : (real.workspace ? [real.workspace] : []);
      const hasReadyProvider = this.draft.providers.some((p) => p.name && p.model && p.baseUrl);
      const hasReport = Boolean(this.context.globalState.get<string>("weeklyReport.latestReportPath"));
      const styleGuideName = this.draft.guides.find((g) => g.id === this.draft.activeGuideId)?.name ?? "Default";
      const extraPrompt = this.context.globalState.get<string>("weeklyReport.extraPrompt", "");
      const extraPromptHistory = this.context.globalState.get<string[]>("weeklyReport.extraPromptHistory", []);
      const reviseFile = this.context.globalState.get<string>("weeklyReport.reviseFilePath", "");
      const reviseEnabled = this.context.globalState.get<boolean>("weeklyReport.reviseEnabled", false);
      const reviseFiles = await collectReportFiles(
        resolveOutputFolder(real.outputFolder),
        this.context.globalState.get<string>("weeklyReport.latestReportPath"),
        [".html"],
      );
      const lang = resolveUILanguage(real.configuration.get<string>("output.language"));
      webviewView.webview.html = renderSettingsHtml(webviewView.webview, {
        activeTab: this.activeTab,
        dirty: this.dirty,
        lang,
        scanFolders: this.draft.scanFolders,
        workspace: real.workspace,
        effective,
        canGenerate: effective.length > 0 && (this.draft.generateHtml || this.draft.generateMd || this.draft.generatePdf || this.draft.generateJson || this.draft.generateCsv) && hasReadyProvider,
        generateHtml: this.draft.generateHtml,
        generateMd: this.draft.generateMd,
        generatePrompt: this.draft.generatePrompt,
        generatePdf: this.draft.generatePdf,
        generateJson: this.draft.generateJson,
        generateCsv: this.draft.generateCsv,
        autoDate: this.draft.autoDate,
        htmlFileName: this.draft.htmlFileName,
        mdFileName: this.draft.mdFileName,
        pdfFileName: this.draft.pdfFileName,
        jsonFileName: this.draft.jsonFileName,
        csvFileName: this.draft.csvFileName,
        outputFolder: this.draft.outputFolder,
        startDate: this.draft.startDate,
        endDate: this.draft.endDate,
        styleGuideEnabled: this.draft.styleGuideEnabled,
        guides: this.draft.guides,
        activeGuideId: this.draft.activeGuideId,
        providers: this.draft.providers,
        defaultId: this.draft.defaultProviderId,
        hasReport,
        styleGuideName,
        extraPrompt,
        extraPromptHistory,
        schedEnabled: real.configuration.get<boolean>("schedule.enabled", false),
        schedWeekday: real.configuration.get<string>("schedule.weekday", "friday"),
        schedTime: real.configuration.get<string>("schedule.time", "17:00"),
        homeProviderId: this.context.globalState.get<string>("weeklyReport.homeProviderId", ""),
        reviseFiles,
        reviseFile,
        reviseEnabled,
      });
    } catch (error) {
      webviewView.webview.html = `<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"></head><body><p>Weekly Report Setup error: ${escapeHtml(error instanceof Error ? error.message : String(error))}</p></body></html>`;
    }
  }

  private async renderAndRender(webviewView: vscode.WebviewView): Promise<void> {
    await this.render(webviewView);
  }

  private markDirty(webviewView: vscode.WebviewView): void {
    this.dirty = true;
    // ponytail: ping the dot only — full re-render would steal typing focus.
    void webviewView.webview.postMessage({ type: "dirty", dirty: true });
  }

  private async handleMessage(webviewView: vscode.WebviewView, rawMessage: unknown): Promise<void> {
    if (!rawMessage || typeof rawMessage !== "object") {
      return;
    }
    const message = rawMessage as { action?: string; id?: string; folder?: string; name?: string; model?: string; baseUrl?: string; apiKey?: string; value?: string; start?: string; end?: string };
    // ponytail: typing-only messages render identical HTML — skip re-render to keep focus.
    let skipRender = false;
    try {
      switch (message.action) {
        case "switchTab":
          if (message.id === "home" || message.id === "settings") {
            this.activeTab = message.id;
          }
          break;
        case "addFolders": {
          const paths = await pickFoldersPaths();
          if (paths.length > 0) {
            const merged = new Map(this.draft.scanFolders.map((folder) => [canonical(folder), folder]));
            for (const folderPath of paths) {
              merged.set(canonical(folderPath), folderPath);
            }
            this.draft.scanFolders = [...merged.values()].sort((a, b) => a.localeCompare(b));
            this.markDirty(webviewView);
          }
          break;
        }
        case "removeFolder":
          if (message.folder && this.draft.scanFolders.includes(message.folder)) {
            this.draft.scanFolders = this.draft.scanFolders.filter((f) => f !== message.folder);
            this.markDirty(webviewView);
          }
          break;
        case "toggleStyleGuide":
          this.draft.styleGuideEnabled = message.value === "on";
          this.markDirty(webviewView);
          break;
        case "selectGuide":
          this.draft.activeGuideId = message.id === "" ? undefined : message.id;
          this.markDirty(webviewView);
          break;
        case "setExtraPrompt":
          await this.context.globalState.update("weeklyReport.extraPrompt", message.value ?? "");
          skipRender = true;
          break;
        case "setHomeProvider":
          await this.context.globalState.update("weeklyReport.homeProviderId", message.id ?? "");
          skipRender = true;
          break;
        case "restorePrompt": {
          const history = this.context.globalState.get<string[]>("weeklyReport.extraPromptHistory", []);
          const item = history[Number(message.id)];
          if (typeof item === "string") {
            await this.context.globalState.update("weeklyReport.extraPrompt", item);
          }
          await this.renderAndRender(webviewView);
          break;
        }
        case "selectReviseFile":
          await this.context.globalState.update("weeklyReport.reviseFilePath", message.id ?? "");
          await this.renderAndRender(webviewView);
          break;
        case "toggleReviseEnabled": {
          const enabled = message.value === "on";
          await this.context.globalState.update("weeklyReport.reviseEnabled", enabled);
          if (!enabled) {
            await this.context.globalState.update("weeklyReport.reviseFilePath", "");
          }
          await this.renderAndRender(webviewView);
          break;
        }
        case "addGuide":
          await addStyleGuides(this.context);
          this.draft.guides = (await listGuideRecords(this.context)).map((guide) => ({
            id: guide.id,
            name: guide.name,
            bundled: guide.bundled,
          }));
          break;
        case "openGuideTemplate": {
          const templateUri = vscode.Uri.joinPath(this.context.extensionUri, "assets", "GUIDE_TEMPLATE.md");
          const document = await vscode.workspace.openTextDocument(templateUri);
          await vscode.window.showTextDocument(document, { preview: true });
          skipRender = true;
          break;
        }
        case "removeGuide":
          this.draft.guides = this.draft.guides.filter((g) => g.id !== message.id);
          if (this.draft.activeGuideId === message.id) {
            this.draft.activeGuideId = undefined;
          }
          this.markDirty(webviewView);
          break;
        case "addProvider":
          if (!message.name || !message.model || !message.baseUrl) {
            void vscode.window.showWarningMessage(t(uiLang(), "suNeedFields"));
            break;
          }
          this.draft.providers.push({
            id: `provider-${Date.now()}-${randomBytes(3).toString("hex")}`,
            name: message.name.trim(),
            model: message.model.trim(),
            baseUrl: message.baseUrl.trim(),
            hasKey: true,
            apiKey: message.apiKey?.trim() ?? "",
            isNew: true,
          });
          this.markDirty(webviewView);
          break;
        case "removeProvider":
          if (message.id && this.draft.providers.some((p) => p.id === message.id)) {
            this.draft.providers = this.draft.providers.filter((p) => p.id !== message.id);
            if (this.draft.defaultProviderId === message.id) {
              this.draft.defaultProviderId = undefined;
            }
            this.markDirty(webviewView);
          }
          break;
        case "setDefaultProvider":
          if (message.id && this.draft.providers.some((p) => p.id === message.id)) {
            this.draft.defaultProviderId = message.id;
            this.markDirty(webviewView);
          }
          break;
        case "testProvider":
          if (message.id) {
            const draftProvider = this.draft.providers.find((p) => p.id === message.id);
            try {
              if (draftProvider && (draftProvider.isNew || draftProvider.apiKey)) {
                await testProviderWithKey(this.context, draftProvider, draftProvider.apiKey || undefined);
              } else {
                await testProvider(this.context, message.id);
              }
            } catch (error) {
              void vscode.window.showWarningMessage(fill(t(uiLang(), "suTestFail"), { e: error instanceof Error ? error.message : String(error) }));
            }
          }
          break;
        case "toggleOutput":
          if (message.id === "html") {
            this.draft.generateHtml = message.value === "on";
            if (!this.draft.generateHtml) {
              this.draft.generatePdf = false;
            }
          } else if (message.id === "md") {
            this.draft.generateMd = message.value === "on";
          } else if (message.id === "prompt") {
            this.draft.generatePrompt = message.value === "on";
          } else if (message.id === "pdf") {
            this.draft.generatePdf = message.value === "on";
            if (this.draft.generatePdf) {
              this.draft.generateHtml = true;
            }
          } else if (message.id === "json") {
            this.draft.generateJson = message.value === "on";
          } else if (message.id === "csv") {
            this.draft.generateCsv = message.value === "on";
          } else if (message.id === "autoDate") {
            this.draft.autoDate = message.value === "on";
          }
          this.markDirty(webviewView);
          break;
        case "setFileName":
          if (message.id && message.name) {
            if (message.id === "html") {
              this.draft.htmlFileName = message.name.trim();
            } else if (message.id === "pdf") {
              this.draft.pdfFileName = message.name.trim();
            } else if (message.id === "json") {
              this.draft.jsonFileName = message.name.trim();
            } else if (message.id === "csv") {
              this.draft.csvFileName = message.name.trim();
            } else {
              this.draft.mdFileName = message.name.trim();
            }
            this.markDirty(webviewView);
            skipRender = true;
          }
          break;
        case "pickOutputFolder": {
          const picked = await vscode.window.showOpenDialog({
            canSelectFiles: false,
            canSelectFolders: true,
            canSelectMany: false,
            openLabel: t(uiLang(), "pickFolderLabel"),
            title: t(uiLang(), "pickFolderTitle"),
          });
          if (picked && picked.length > 0) {
            this.draft.outputFolder = picked[0].fsPath;
            this.markDirty(webviewView);
          }
          break;
        }
        case "clearOutputFolder":
          this.draft.outputFolder = "";
          this.markDirty(webviewView);
          break;
        case "setDates":
          this.draft.startDate = message.start ?? "";
          this.draft.endDate = message.end ?? "";
          this.markDirty(webviewView);
          skipRender = true;
          break;
        case "setSchedule": {
          // ponytail: schedule writes straight to settings, no draft staging.
          const configuration = vscode.workspace.getConfiguration("weeklyReport");
          if (message.id === "enabled") {
            await configuration.update("schedule.enabled", message.value === "on", vscode.ConfigurationTarget.Global);
          } else if (message.id === "weekday" && message.value) {
            await configuration.update("schedule.weekday", message.value, vscode.ConfigurationTarget.Global);
          } else if (message.id === "time" && message.value) {
            await configuration.update("schedule.time", message.value, vscode.ConfigurationTarget.Global);
          }
          skipRender = true;
          break;
        }
        case "reset":
          await this.loadDraft();
          break;
        case "save":
          await this.saveDraft();
          break;
        case "generate":
          await vscode.commands.executeCommand("weeklyReport.chooseFoldersAndGenerate");
          break;
        case "generateBlocked": {
          const draftHtml = this.draft.generateHtml;
          const draftMd = this.draft.generateMd;
          const draftPdf = this.draft.generatePdf;
          const draftJson = this.draft.generateJson;
          const draftCsv = this.draft.generateCsv;
          const providerOk = this.draft.providers.some((p) => p.name && p.model && p.baseUrl);
          const effective = this.draft.scanFolders.length > 0 ? this.draft.scanFolders : ((await this.currentRealState()).workspace ? [1] : []);
          const reasons: string[] = [];
          if (effective.length === 0) {
            reasons.push(t(uiLang(), "rScan"));
          }
          if (!draftHtml && !draftMd && !draftPdf && !draftJson && !draftCsv) {
            reasons.push(t(uiLang(), "rOut"));
          }
          if (!providerOk) {
            reasons.push(t(uiLang(), "rProv"));
          }
          const action = await vscode.window.showWarningMessage(
            `${t(uiLang(), "cantGen")}\n\n${t(uiLang(), "causes")}:\n${reasons.join("\n")}\n\n${t(uiLang(), "goSettings")}`,
            "Open Settings",
          );
          if (action === "Open Settings") {
            this.activeTab = "settings";
          }
          break;
        }
        case "preview":
          await vscode.commands.executeCommand("weeklyReport.previewReport");
          break;
        case "detectEmail":
          await vscode.commands.executeCommand("weeklyReport.detectAuthorEmail");
          break;
        case "setLanguage":
          // ponytail: instant apply + re-render, so the Setup UI switches language right away.
          if (message.value === "th" || message.value === "en") {
            await vscode.workspace
              .getConfiguration("weeklyReport")
              .update("output.language", message.value, vscode.ConfigurationTarget.Global);
          }
          break;
        default:
          return;
      }
    } catch (error) {
      void vscode.window.showErrorMessage(fill(t(uiLang(), "suSetupFail"), { e: error instanceof Error ? error.message : String(error) }));
    } finally {
      if (skipRender) {
        return;
      }
      try {
        await this.renderAndRender(webviewView);
      } catch {
        // Keep last rendered content.
      }
    }
  }

  private async saveDraft(): Promise<void> {
    const configuration = vscode.workspace.getConfiguration("weeklyReport");
    await configuration.update("scan.folders", this.draft.scanFolders, vscode.ConfigurationTarget.Global);
    await configuration.update("output.generateHtml", this.draft.generateHtml, vscode.ConfigurationTarget.Global);
    await configuration.update("output.generateMd", this.draft.generateMd, vscode.ConfigurationTarget.Global);
    await configuration.update("output.generatePrompt", this.draft.generatePrompt, vscode.ConfigurationTarget.Global);
    await configuration.update("output.generatePdf", this.draft.generatePdf, vscode.ConfigurationTarget.Global);
    await configuration.update("output.generateJson", this.draft.generateJson, vscode.ConfigurationTarget.Global);
    await configuration.update("output.generateCsv", this.draft.generateCsv, vscode.ConfigurationTarget.Global);
    await configuration.update("output.autoDate", this.draft.autoDate, vscode.ConfigurationTarget.Global);
    await configuration.update("output.htmlFileName", this.draft.htmlFileName, vscode.ConfigurationTarget.Global);
    await configuration.update("output.mdFileName", this.draft.mdFileName, vscode.ConfigurationTarget.Global);
    await configuration.update("output.pdfFileName", this.draft.pdfFileName, vscode.ConfigurationTarget.Global);
    await configuration.update("output.jsonFileName", this.draft.jsonFileName, vscode.ConfigurationTarget.Global);
    await configuration.update("output.csvFileName", this.draft.csvFileName, vscode.ConfigurationTarget.Global);
    await configuration.update("output.folder", this.draft.outputFolder, vscode.ConfigurationTarget.Global);
    await configuration.update("period.startDate", this.draft.startDate, vscode.ConfigurationTarget.Global);
    await configuration.update("period.endDate", this.draft.endDate, vscode.ConfigurationTarget.Global);
    await this.context.globalState.update("weeklyReport.styleGuideEnabled", this.draft.styleGuideEnabled);

    if (this.draft.activeGuideId === undefined) {
      await this.context.globalState.update("weeklyReport.activeStyleGuideId", undefined);
    } else {
      await this.context.globalState.update("weeklyReport.activeStyleGuideId", this.draft.activeGuideId);
    }

    const removedGuides = (await this.savedGuideIds()).filter((id) => !this.draft.guides.some((g) => g.id === id));
    for (const id of removedGuides) {
      await removeGuideRecord(this.context, id);
    }
    const removedProviderIds = this.savedProviderIds.filter((id) => !this.draft.providers.some((p) => p.id === id));
    for (const id of removedProviderIds) {
      await removeProvider(this.context, id);
    }
    for (const provider of this.draft.providers) {
      if (provider.isNew) {
        await saveProvider(this.context, { name: provider.name, model: provider.model, baseUrl: provider.baseUrl, apiKey: provider.apiKey });
      }
    }
    const defaultProviderId = this.draft.defaultProviderId ?? this.draft.providers[0]?.id;
    if (defaultProviderId) {
      await setDefaultProvider(this.context, defaultProviderId);
    }
    await this.loadDraft();
    void vscode.window.showInformationMessage(t(uiLang(), "suSaved"));
  }

  private async savedGuideIds(): Promise<string[]> {
    return (await listGuideRecords(this.context)).map((g) => g.id);
  }
}

function canonical(value: string): string {
  return process.platform === "win32" ? value.toLowerCase() : value;
}

async function testProviderWithKey(context: vscode.ExtensionContext, provider: { id: string; name: string; model: string; baseUrl: string }, apiKey: string | undefined): Promise<void> {
  const { callChatCompletion } = await import("./llm");
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Testing ${provider.name}`, cancellable: false },
    async () => {
      const reply = await callChatCompletion(provider, apiKey, [{ role: "user", content: "Reply with exactly: OK" }]);
      void vscode.window.showInformationMessage(`${provider.name}: ${reply.trim().slice(0, 80)}`);
    },
  );
}

// Keep a cast of the helper re-exported below to simplify usage in render.

interface ViewState {
  activeTab: "home" | "settings";
  dirty: boolean;
  lang: UILanguage;
  scanFolders: string[];
  workspace: string | undefined;
  effective: string[];
  canGenerate: boolean;
  generateHtml: boolean;
  generateMd: boolean;
  generatePrompt: boolean;
  generatePdf: boolean;
  generateJson: boolean;
  generateCsv: boolean;
  autoDate: boolean;
  htmlFileName: string;
  mdFileName: string;
  pdfFileName: string;
  jsonFileName: string;
  csvFileName: string;
  outputFolder: string;
  startDate: string;
  endDate: string;
  styleGuideEnabled: boolean;
  guides: GuideDraft[];
  activeGuideId: string | undefined;
  providers: ProviderDraft[];
  defaultId: string | undefined;
  hasReport: boolean;
  styleGuideName: string;
  extraPrompt: string;
  extraPromptHistory: string[];
  schedEnabled: boolean;
  schedWeekday: string;
  schedTime: string;
  reviseFiles: string[];
  reviseFile: string;
  reviseEnabled: boolean;
  homeProviderId: string;
}

function renderSettingsHtml(webview: vscode.Webview, state: ViewState): string {
  const nonce = randomBytes(16).toString("hex");
  const folderRows = state.scanFolders.map((folder) => `
    <div class="row">
      <span class="sub">${escapeHtml(folder)}</span>
      <button class="danger" data-action="removeFolder" data-folder="${escapeHtml(folder)}">${t(state.lang, "removeBtn")}</button>
    </div>`).join("");
  const workspaceRow = !state.scanFolders.length && state.workspace
    ? `<div class="row"><span class="sub">${escapeHtml(state.workspace)} <span class="badge">workspace</span></span></div>`
    : "";
  const fallbackRow = state.effective.length === 0
    ? `<p class="sub"><em>${t(state.lang, "noScan")}</em></p>`
    : "";

  const guideOptions = state.guides.map((guide) =>
    `<option value="${escapeHtml(guide.id)}"${guide.id === state.activeGuideId ? " selected" : ""}>${escapeHtml(guide.name)}</option>`).join("");

  const providerCards = state.providers.map((provider) => `
    <div class="row">
      <span class="sub">${escapeHtml(provider.name)}${provider.id === state.defaultId ? '<span class="badge">default</span>' : ""}${provider.isNew ? ' <span class="badge secondary">new</span>' : ""}</span>
      <div class="actions">
        <button class="secondary" data-action="testProvider" data-id="${escapeHtml(provider.id)}">Test</button>
        <button class="secondary" data-action="setDefaultProvider" data-id="${escapeHtml(provider.id)}"${provider.id === state.defaultId ? " disabled" : ""}>Default</button>
        <button class="danger" data-action="removeProvider" data-id="${escapeHtml(provider.id)}">${t(state.lang, "removeBtn")}</button>
      </div>
    </div>`).join("") || `<p class="sub"><em>${t(state.lang, "noProviders")}</em></p>`;

  return `<!DOCTYPE html>
<html lang="${state.lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <title>Weekly Report Setup</title>
  <style>
    body { color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); margin: 0; padding: 16px; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    .lead { color: var(--vscode-descriptionForeground); margin: 0 0 12px; }
    section { margin-bottom: 18px; }
    h2 { font-size: 12px; text-transform: uppercase; letter-spacing: .05em; color: var(--vscode-descriptionForeground); margin: 14px 0 8px; padding-bottom: 6px; border-bottom: 1px solid var(--vscode-widget-border); }
    .box { border: 1px solid var(--vscode-widget-border); border-radius: 6px; padding: 12px; background: var(--vscode-editorWidget-background); }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--vscode-widget-border); }
    .row:last-child { border-bottom: 0; }
    .row .sub { color: var(--vscode-foreground); font-size: 13px; overflow-wrap: anywhere; }
    .actions { display: flex; gap: 6px; flex-shrink: 0; flex-wrap: wrap; }
    .sub { color: var(--vscode-descriptionForeground); margin: 3px 0 0; font-size: 12px; }
    .badge { color: var(--vscode-badge-foreground); background: var(--vscode-badge-background); border-radius: 10px; font-size: 10px; padding: 1px 6px; margin-left: 4px; }
    .badge.secondary { color: var(--vscode-descriptionForeground); background: var(--vscode-input-background); }
    button { font: inherit; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 2px; cursor: pointer; padding: 6px 10px; }
    button:hover { background: var(--vscode-button-hoverBackground); }
    button:disabled { cursor: default; opacity: .5; }
    button.secondary { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
    button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
    button.danger { color: var(--vscode-errorForeground); background: transparent; border: 1px solid var(--vscode-errorForeground); }
    button.big.blocked { opacity: 0.5; cursor: pointer; }
    button.big.blocked:hover { opacity: 0.6; }
    input, select, textarea { font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-widget-border)); border-radius: 2px; padding: 6px 8px; width: 100%; box-sizing: border-box; margin-bottom: 8px; }
    input:focus, select:focus, textarea:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
    textarea { resize: vertical; min-height: 76px; }
    textarea::placeholder { color: var(--vscode-input-placeholderForeground); }
    select { background-color: var(--vscode-dropdown-background, var(--vscode-input-background)); }
    .form { margin-top: 8px; }
    .modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.45); display: flex; align-items: center; justify-content: center; z-index: 100; }
    .modal-backdrop[hidden] { display: none; }
    .modal { background: var(--vscode-editor-background); border: 1px solid var(--vscode-widget-border); border-radius: 6px; padding: 16px; width: min(420px, 92%); max-height: 80%; overflow: auto; }
    .modal h3 { margin: 0 0 10px; font-size: 14px; }
    .modal .actions { margin-top: 12px; justify-content: flex-end; }
    .modal label.radio { display: flex; gap: 8px; align-items: center; padding: 6px 0; border-bottom: 1px solid var(--vscode-widget-border); cursor: pointer; }
    .modal label.radio input { width: auto; margin: 0; }
    .big { width: 100%; margin-top: 6px; }
    .progress { display: flex; gap: 6px; margin-top: 8px; }
    .progress .big { margin-top: 0; }
    .check { display: flex; align-items: center; gap: 8px; padding: 6px 0; color: var(--vscode-foreground); cursor: pointer; }
    .check input { width: 14px; height: 14px; margin: 0; flex-shrink: 0; }
    .names { display: grid; gap: 6px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--vscode-widget-border); }
    .names label { display: grid; grid-template-columns: 44px 1fr; align-items: center; gap: 8px; font-size: 12px; color: var(--vscode-descriptionForeground); }
    .names input { margin: 0; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; }
    .hint { margin-top: 6px; font-size: 11px; color: var(--vscode-descriptionForeground); }
    .box label.field { display: block; margin: 8px 0 0; font-size: 12px; color: var(--vscode-descriptionForeground); }
    .box label.field input, .box label.field select { margin-top: 4px; margin-bottom: 0; }
    .datebox .field { display: block; margin-bottom: 8px; font-size: 12px; color: var(--vscode-descriptionForeground); }
    .datebox input[type="date"] { border-color: var(--vscode-input-border, var(--vscode-widget-border)); margin-top: 4px; cursor: text; }
    .saved { color: var(--vscode-descriptionForeground); }
    .saved.dirty { color: var(--vscode-warningForeground); font-weight: 600; }
    .tabs { display: flex; gap: 6px; margin-bottom: 12px; }
    .tabs button { flex: 1; background: var(--vscode-editorWidget-background); border: 1px solid var(--vscode-widget-border); border-radius: 6px; color: var(--vscode-foreground); padding: 8px 0; cursor: pointer; }
    .tabs button:hover { border-color: var(--vscode-focusBorder); }
    .tabs button.active { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border-color: transparent; }
  </style>
</head>
<body>
  <h1>Weekly Report</h1>
  <p class="lead">${t(state.lang, "saveLead")}</p>

  <nav class="tabs">
    <button data-tab="home" class="${state.activeTab === "home" ? "active" : ""}">${t(state.lang, "tabHome")}</button>
    <button data-tab="settings" class="${state.activeTab === "settings" ? "active" : ""}">${t(state.lang, "tabSettings")}<span id="dirtyDot" class="saved${state.dirty ? " dirty" : ""}">${state.dirty ? " ●" : ""}</span></button>
  </nav>

  ${state.activeTab === "settings" ? `
  <section>
    <h2>${t(state.lang, "langTitle")}</h2>
    <div class="box">
      <label class="field">${t(state.lang, "langLabel")}
        <select id="langSelect" data-language>
          <option value="th"${state.lang === "th" ? " selected" : ""}>ไทย</option>
          <option value="en"${state.lang === "en" ? " selected" : ""}>English</option>
        </select>
      </label>
      <p class="sub hint">${t(state.lang, "langHint")}</p>
    </div>
  </section>

  <section>
    <h2>Scan Folders</h2>
    <div class="box">
      ${folderRows || ""}
      ${workspaceRow}
      ${fallbackRow}
      <div class="actions" style="margin-top:8px;"><button class="secondary" data-action="addFolders">${t(state.lang, "addFolder")}</button></div>
    </div>
  </section>

  <section>
    <h2>Report Guide</h2>
    <label class="check"><input type="checkbox" data-style-guide${state.styleGuideEnabled ? " checked" : ""}><span>${t(state.lang, "useGuide")}</span></label>
    ${state.styleGuideEnabled
      ? `<div class="box" style="margin-top:8px">
          <label class="field">Active guide
            <select id="guideSelect" data-guide-select>
              <option value="">${t(state.lang, "noGuideOpt")}</option>
              ${guideOptions}
            </select>
          </label>
          <div class="actions" style="margin-top:4px;">
            <button class="secondary" data-action="addGuide">${t(state.lang, "addGuide")}</button>
            <button class="secondary" id="guideHelpBtn" title="${t(state.lang, "guideHelpBtn")}">ⓘ</button>
            <button class="danger" id="guideRemoveBtn"${state.guides.length === 0 ? " disabled" : ""}>${t(state.lang, "delGuide")}</button>
          </div>
        </div>`
      : `<p class="sub hint" style="margin-top:8px">${t(state.lang, "guideOff")}</p>`}
  </section>

  <section>
    <h2>${t(state.lang, "apiTitle")}</h2>
    <div class="box">
      ${providerCards}
      <button class="secondary" id="addProviderBtn" style="margin-top:8px">${t(state.lang, "addProvider")}</button>
    </div>
  </section>

  <section>
    <h2>Report Date Range</h2>
    <div class="box datebox">
      <label class="field">${t(state.lang, "fromLabel")}<input id="startDate" type="date" value="${escapeHtml(state.startDate)}"></label>
      <label class="field">${t(state.lang, "toLabel")}<input id="endDate" type="date" value="${escapeHtml(state.endDate)}"></label>
      <p class="sub hint">${t(state.lang, "dateHint")}</p>
    </div>
  </section>

  <section>
    <h2>Output Files</h2>
    <div class="box">
      <div class="row">
        <span class="sub">${state.outputFolder ? escapeHtml(state.outputFolder) : `<em>${t(state.lang, "noOutFolder")}</em>`}</span>
        <div class="actions">
          <button class="secondary" data-action="pickOutputFolder">${t(state.lang, "pickFolder")}</button>
          ${state.outputFolder ? `<button class="danger" data-action="clearOutputFolder">${t(state.lang, "clearBtn")}</button>` : ""}
        </div>
      </div>
      <p class="sub hint">${t(state.lang, "outHint")}</p>
      <label class="check"><input type="checkbox" data-output="html"${state.generateHtml ? " checked" : ""}><span>HTML report (.html)</span></label>
      <label class="check"><input type="checkbox" data-output="md"${state.generateMd ? " checked" : ""}><span>Markdown summary (.md)</span></label>
      <label class="check"><input type="checkbox" data-output="pdf"${state.generatePdf ? " checked" : ""}><span>PDF export (.pdf)</span></label>
      <label class="check"><input type="checkbox" data-output="json"${state.generateJson ? " checked" : ""}><span>${t(state.lang, "jsonLabel")}</span></label>
      <label class="check"><input type="checkbox" data-output="csv"${state.generateCsv ? " checked" : ""}><span>${t(state.lang, "csvLabel")}</span></label>
      <p class="sub hint">${t(state.lang, "pickOneHint")}</p>
      <label class="check"><input type="checkbox" data-output="autoDate"${state.autoDate ? " checked" : ""}><span>${t(state.lang, "autoDateLabel")}</span></label>
      <div class="names">
        <label>HTML<input id="htmlFile" placeholder="${t(state.lang, "htmlPh")}" value="${escapeHtml(state.htmlFileName)}"></label>
        <label>MD<input id="mdFile" placeholder="${t(state.lang, "mdPh")}" value="${escapeHtml(state.mdFileName)}"></label>
        <label>PDF<input id="pdfFile" placeholder="${t(state.lang, "pdfPh")}" value="${escapeHtml(state.pdfFileName)}"></label>
        <label>JSON<input id="jsonFile" placeholder="${t(state.lang, "jsonPh")}" value="${escapeHtml(state.jsonFileName)}"></label>
        <label>CSV<input id="csvFile" placeholder="${t(state.lang, "csvPh")}" value="${escapeHtml(state.csvFileName)}"></label>
      </div>

      <label class="check"><input type="checkbox" data-output="prompt"${state.generatePrompt ? " checked" : ""}><span>Kilo prompt (.md)</span></label>
    </div>
  </section>

  <section>
    <h2>${t(state.lang, "schedTitle")}</h2>
    <div class="box">
      <label class="check"><input type="checkbox" data-schedule-enabled${state.schedEnabled ? " checked" : ""}><span>${t(state.lang, "schedEnable")}</span></label>
      <div class="grid2">
      <label class="field">${t(state.lang, "schedDay")}
        <select id="schedWeekday" data-schedule-weekday>
          ${["everyday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((d) => `<option value="${d}"${d === state.schedWeekday ? " selected" : ""}>${t(state.lang, d as "everyday")}</option>`).join("")}
        </select>
      </label>
      <label class="field">${t(state.lang, "schedTime")}<input id="schedTime" type="time" value="${escapeHtml(state.schedTime)}"></label>
      </div>
      <p class="sub hint">${t(state.lang, "schedHint")}</p>
    </div>
  </section>

  <div class="actions" style="margin-top:6px;">
    <button id="saveBtn" class="big" data-action="save"${state.dirty ? "" : " disabled"}>Save</button>
    <button id="resetBtn" class="secondary big" data-action="reset"${state.dirty ? "" : " disabled"}>Reset</button>
  </div>
  ` : ""}

  ${state.activeTab === "home" ? `
  <section>
    <h2>${t(state.lang, "extraTitle")}</h2>
    <label class="field">
      <textarea id="extraPrompt" rows="4" placeholder="prompt... (optional)">${escapeHtml(state.extraPrompt)}</textarea>
    </label>
    <p class="sub hint">${t(state.lang, "extraHint")}</p>
    ${state.extraPromptHistory.length > 0 ? `
    <div class="box" style="margin-top:6px">
      <p class="sub hint" style="margin-top:0">${t(state.lang, "extraHist")}</p>
      ${state.extraPromptHistory.map((item, index) => ({ item, index })).reverse().map(({ item, index }) => `<button class="secondary" style="display:block;width:100%;text-align:left;margin-bottom:4px;white-space:pre-wrap" data-action="restorePrompt" data-id="${index}">${escapeHtml(item)}</button>`).join("")}
    </div>` : ""}
    <label class="check"><input type="checkbox" data-revise-enabled${state.reviseEnabled ? " checked" : ""}><span>Edit File</span></label>
    ${state.reviseEnabled ? `
    <label class="field">${t(state.lang, "reviseLabel")}
      <select id="reviseSelect" data-revise-select>
        <option value="">${t(state.lang, "newReportOpt")}</option>
        ${state.reviseFiles.map((file) => `<option value="${escapeHtml(file)}"${file === state.reviseFile ? " selected" : ""}>${escapeHtml(file.split(/[\\/]/).pop() ?? file)}</option>`).join("")}
      </select>
    </label>
    ${state.reviseFile
      ? `<p class="sub hint">${t(state.lang, "reviseHint")}</p>`
      : ""}` : ""}
  </section>
  ${state.providers.length > 0 ? `
  <section>
    <h2>${t(state.lang, "homeProvLabel")}</h2>
    <label class="field">
      <select id="homeProvider" data-home-provider>
        <option value="">${t(state.lang, "homeProvAsk")}</option>
        ${state.providers.filter((p) => p.name && p.model && p.baseUrl).map((p) => `<option value="${escapeHtml(p.id)}"${p.id === state.homeProviderId ? " selected" : ""}>${escapeHtml(p.name)} · ${escapeHtml(p.model)}</option>`).join("")}
      </select>
    </label>
  </section>` : ""}
  <section>
    <h2>Quick Actions</h2>
    ${state.canGenerate
      ? `<button class="big" data-action="generate">Generate Report</button>`
      : `<button class="big blocked" data-action="generateBlocked" title="${t(state.lang, "genBlockedWhy")}">Generate Report</button>
         <p class="sub hint" style="color: var(--vscode-errorForeground);">${t(state.lang, "genBlockedWarn")}</p>`}
    <div class="progress">
      <button class="secondary big" data-action="detectEmail">Detect Email</button>
      <button class="secondary big" data-action="preview"${state.hasReport ? "" : " disabled"}>Preview</button>
    </div>
  </section>
  ` : ""}

  <div class="modal-backdrop" id="guideRemoveModal" hidden>
    <div class="modal">
      <h3>${t(state.lang, "delGuideTitle")}</h3>
      ${state.guides.map((g) => `<label class="radio"><input type="radio" name="delGuide" value="${escapeHtml(g.id)}"><span>${escapeHtml(g.name)}</span></label>`).join("")}
      <div class="actions">
        <button class="danger" id="confirmDelGuide">${t(state.lang, "removeBtn")}</button>
        <button class="secondary" data-close-modal="guideRemoveModal">${t(state.lang, "cancelBtn")}</button>
      </div>
    </div>
  </div>
  <div class="modal-backdrop" id="guideHelpModal" hidden>
    <div class="modal">
      <h3>${t(state.lang, "guideHelpBtn")}</h3>
      <p class="sub">${t(state.lang, "guideHelpL0")}</p>
      <p class="sub">${t(state.lang, "guideHelpL1")}</p>
      <p class="sub">${t(state.lang, "guideHelpL2")}</p>
      <p class="sub">${t(state.lang, "guideHelpL3")}</p>
      <p class="sub">${t(state.lang, "guideHelpL4")}</p>
      <p class="sub hint">${t(state.lang, "guideHelpL5")}</p>
      <p class="sub hint">${t(state.lang, "guideHelpL6")}</p>
      <div class="actions">
        <button class="secondary" id="openGuideTemplate">${t(state.lang, "openTemplate")}</button>
        <button class="secondary" data-close-modal="guideHelpModal">${t(state.lang, "closeBtn")}</button>
      </div>
    </div>
  </div>
  <div class="modal-backdrop" id="providerModal" hidden>
    <div class="modal">
      <h3>${t(state.lang, "addProviderTitle")}</h3>
      <form class="form" id="pf">
        <input id="pName" placeholder="${t(state.lang, "pNamePh")}">
        <input id="pModel" placeholder="${t(state.lang, "pModelPh")}">
        <input id="pBaseUrl" placeholder="${t(state.lang, "pBasePh")}">
        <input id="pKey" type="password" placeholder="${t(state.lang, "pKeyPh")}">
        <button id="addBtn" type="submit">${t(state.lang, "addProviderBtn")}</button>
      </form>
      <div class="actions">
        <button class="secondary" data-close-modal="providerModal">${t(state.lang, "cancelBtn")}</button>
      </div>
    </div>
  </div>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    window.addEventListener('message', (event) => {
      // ponytail: dirty ping updates the dot without a re-render, so typing keeps focus.
      if (event.data && event.data.type === 'dirty') {
        const dot = document.getElementById('dirtyDot');
        if (dot) { dot.textContent = event.data.dirty ? ' ●' : ''; dot.classList.toggle('dirty', !!event.data.dirty); }
        const save = document.getElementById('saveBtn');
        if (save) save.disabled = !event.data.dirty;
        const reset = document.getElementById('resetBtn');
        if (reset) reset.disabled = !event.data.dirty;
      }
    });
    document.querySelectorAll('button[data-tab]').forEach((button) => {
      button.addEventListener('click', () => vscode.postMessage({ action: 'switchTab', id: button.dataset.tab }));
    });
    document.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('button[data-action]') : null;
      if (!button || button.disabled) return;
      // ponytail: browser-chat UX, clear prompt input instantly on send; storage cleared after confirm, cancel restores on re-render.
      if (button.dataset.action === 'generate') { const t = el('extraPrompt'); if (t) t.value = ''; }
      vscode.postMessage({ action: button.dataset.action, id: button.dataset.id, folder: button.dataset.folder });
    });
    let elapsed = false;
    document.querySelectorAll('input[data-output]').forEach((input) => {
      input.addEventListener('change', () => { elapsed = true; vscode.postMessage({ action: 'toggleOutput', id: input.dataset.output, value: input.checked ? 'on' : 'off' }); });
    });
    const sg = document.querySelector('input[data-style-guide]');
    if (sg) sg.addEventListener('change', () => vscode.postMessage({ action: 'toggleStyleGuide', value: sg.checked ? 'on' : 'off' }));
    const gs = document.querySelector('select[data-guide-select]');
    if (gs) gs.addEventListener('change', () => vscode.postMessage({ action: 'selectGuide', id: gs.value }));
    const lg = document.querySelector('select[data-language]');
    if (lg) lg.addEventListener('change', () => vscode.postMessage({ action: 'setLanguage', value: lg.value }));
    const xp = el('extraPrompt');
    // ponytail: debounce keystrokes, one globalState write per pause instead of per key.
    let xpTimer = 0;
    if (xp) xp.addEventListener('input', () => { clearTimeout(xpTimer); xpTimer = setTimeout(() => vscode.postMessage({ action: 'setExtraPrompt', value: xp.value }), 300); });
    const rs = document.querySelector('select[data-revise-select]');
    if (rs) rs.addEventListener('change', () => vscode.postMessage({ action: 'selectReviseFile', id: rs.value }));
    const hp = document.querySelector('select[data-home-provider]');
    if (hp) hp.addEventListener('change', () => vscode.postMessage({ action: 'setHomeProvider', id: hp.value }));
    const re = document.querySelector('input[data-revise-enabled]');
    if (re) re.addEventListener('change', () => vscode.postMessage({ action: 'toggleReviseEnabled', value: re.checked ? 'on' : 'off' }));
    const se = document.querySelector('input[data-schedule-enabled]');
    if (se) se.addEventListener('change', () => vscode.postMessage({ action: 'setSchedule', id: 'enabled', value: se.checked ? 'on' : 'off' }));
    const sw = document.querySelector('select[data-schedule-weekday]');
    if (sw) sw.addEventListener('change', () => vscode.postMessage({ action: 'setSchedule', id: 'weekday', value: sw.value }));
    const st = el('schedTime');
    if (st) st.addEventListener('change', () => vscode.postMessage({ action: 'setSchedule', id: 'time', value: st.value }));
    function openModal(id) { const m = el(id); if (m) m.hidden = false; }
    function closeModal(id) { const m = el(id); if (m) m.hidden = true; }
    document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.closeModal)));
    document.querySelectorAll('.modal-backdrop').forEach((bd) => bd.addEventListener('click', (e) => { if (e.target === bd) bd.hidden = true; }));
    const helpBtn = el('guideHelpBtn');
    if (helpBtn) helpBtn.addEventListener('click', () => openModal('guideHelpModal'));
    const otBtn = el('openGuideTemplate');
    if (otBtn) otBtn.addEventListener('click', () => vscode.postMessage({ action: 'openGuideTemplate' }));
    const grBtn = el('guideRemoveBtn');
    if (grBtn) grBtn.addEventListener('click', () => openModal('guideRemoveModal'));
    const cdg = el('confirmDelGuide');
    if (cdg) cdg.addEventListener('click', () => { const sel = document.querySelector('input[name="delGuide"]:checked'); if (sel) vscode.postMessage({ action: 'removeGuide', id: sel.value }); });
    const apBtn = el('addProviderBtn');
    if (apBtn) apBtn.addEventListener('click', () => openModal('providerModal'));
    const pfForm = el('pf');
    const addBtn = el('addBtn');
    if (pfForm && addBtn) {
      const fields = ['pName', 'pModel', 'pBaseUrl'];
      function fieldsOk() { return fields.every((id) => el(id).value.trim() !== ''); }
      fields.forEach((id) => el(id).addEventListener('input', () => { addBtn.disabled = !fieldsOk(); }));
      addBtn.disabled = !fieldsOk();
      pfForm.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!fieldsOk() || addBtn.disabled) return;
        vscode.postMessage({ action: 'addProvider', name: el('pName').value, model: el('pModel').value, baseUrl: el('pBaseUrl').value, apiKey: el('pKey').value });
      });
    }
    ['htmlFile', 'mdFile', 'pdfFile', 'jsonFile', 'csvFile'].forEach((fid) => {
      const field = el(fid);
      if (field) field.addEventListener('change', () => vscode.postMessage({ action: 'setFileName', id: fid === 'htmlFile' ? 'html' : fid === 'pdfFile' ? 'pdf' : fid === 'jsonFile' ? 'json' : fid === 'csvFile' ? 'csv' : 'md', name: field.value }));
    });
    ['startDate', 'endDate'].forEach((id) => {
      const field = el(id);
      if (field) field.addEventListener('change', () => vscode.postMessage({ action: 'setDates', start: el('startDate').value, end: el('endDate').value }));
    });
    function el(id) { return document.getElementById(id); }
  </script>
</body>
</html>`;
}
