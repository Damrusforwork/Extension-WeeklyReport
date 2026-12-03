import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { collectReportFiles, resolveOutputFolder } from "./folders";
import {
  appendReportIndex,
  isWeekPickerConfigured,
  assertGitAvailable,
  AuthorMode,
  buildGitLogSummary,
  buildKiloPrompt,
  buildOutputFileName,
  buildPrintToPdfArgs,
  buildReportCsv,
  buildReportJson,
  extractCssFromGuide,
  MAX_GUIDE_CSS_BYTES,
  migratedSetting,
  nextScheduleDelay,
  readReportIndex,
  renderReport,
  renderWeekPicker,
  StyleMode,
  thaiWeekLabel,
  DateRange,
  collectAuthorEmails,
  collectRepository,
  findGitRepositories,
  ReportLanguage,
  RepositoryData,
  reportTotals,
  resolveDateRange,
  resolveUserPath,
  validateReportHtml,
} from "./core";
import { listGuideRecords, openStyleGuideManager } from "./manager";
import { defaultProvider, listProviders, openApiProviders, pickProvider, providerApiKey } from "./apiProviders";
import { type LLMProvider, refineReportHtml } from "./llm";
import { fill, t } from "./i18n";
import { uiLang } from "./uiLang";
import { SetupViewProvider } from "./setup";
import { openProjectPicker } from "./projectPicker";

interface Settings {
  scanFolders: string[];
  days: number;
  authorMode: AuthorMode;
  authorEmails: string[];
  maxDepth: number;
  includeMergeCommits: boolean;
  outputFolder: string;
  openAfterGenerate: boolean;
  reportLanguage: ReportLanguage;
  includeGitStats: boolean;
  includeChangedFiles: boolean;
  skipEmptyRepositories: boolean;
  gitPath: string;
  startDate: string;
  endDate: string;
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
  reportBaseUrl: string;
  reportIndexPath: string;
  schedEnabled: boolean;
  schedWeekday: string;
  schedTime: string;
}

interface ScanResult {
  discovered: string[];
  activeRepositories: RepositoryData[];
  warnings: string[];
}

interface GenerateResult {
  warnings: string[];
  reportPath: string;
  promptPath: string;
  jsonPath: string;
  csvPath: string;
  activeRepositories: RepositoryData[];
  aborted?: boolean;
  cancelled?: boolean;
}

let outputChannel: vscode.OutputChannel;
let lastScanLines: string[] = ["No scan has been run in this VS Code session."];

export function activate(context: vscode.ExtensionContext): void {
  outputChannel = vscode.window.createOutputChannel("Weekly Report");
  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBarItem.text = "$(graph) Weekly Report";
  statusBarItem.tooltip = "Select Git projects and generate a weekly report";
  statusBarItem.command = "weeklyReport.chooseFoldersAndGenerate";
  statusBarItem.show();

  const setupViewProvider = new SetupViewProvider(context);
  context.subscriptions.push(
    outputChannel,
    statusBarItem,
    vscode.window.registerWebviewViewProvider(SetupViewProvider.viewType, setupViewProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand("weeklyReport.showSetup", () =>
      vscode.commands.executeCommand("weeklyReport.setup.focus"),
    ),
    vscode.commands.registerCommand("weeklyReport.generate", () => generateWeeklyReport(context)),
    vscode.commands.registerCommand("weeklyReport.chooseFoldersAndGenerate", () => chooseFoldersAndGenerate(context)),
    vscode.commands.registerCommand("weeklyReport.openLatest", () => openLatestReport(context)),
    vscode.commands.registerCommand("weeklyReport.openSettings", () => {
      return vscode.commands.executeCommand("workbench.action.openSettings", `@ext:${context.extension.id}`);
    }),
    vscode.commands.registerCommand("weeklyReport.showScanResult", showScanResult),
    vscode.commands.registerCommand("weeklyReport.selectScanFolders", selectScanFolders),
    vscode.commands.registerCommand("weeklyReport.manageStyleGuides", () => openStyleGuideManager(context)),
    vscode.commands.registerCommand("weeklyReport.detectAuthorEmail", () => detectAuthorEmail()),
    vscode.commands.registerCommand("weeklyReport.previewReport", () => previewLatestReport(context)),
    vscode.commands.registerCommand("weeklyReport.manageApiProviders", () => openApiProviders(context)),
  );

  void maybeShowOnboarding(context, setupViewProvider);
  startScheduler(context);
}

export function deactivate(): void {
  // VS Code disposes registered resources through the extension context.
}

function startElapsedTicker(
  progress: vscode.Progress<{ message?: string; increment?: number }>,
  label: string,
): () => void {
  const start = Date.now();
  const timer = setInterval(() => {
    const secs = Math.round((Date.now() - start) / 1000);
    progress.report({ message: `${label} (${secs}s)…` });
  }, 3000);
  const killer = setTimeout(() => clearInterval(timer), 150_000);
  return () => {
    clearInterval(timer);
    clearTimeout(killer);
  };
}

async function nextAvailablePath(candidate: string): Promise<string> {
  try {
    await fs.access(candidate);
  } catch {
    return candidate;
  }
  const ext = path.extname(candidate);
  const base = candidate.slice(0, candidate.length - ext.length);
  for (let n = 1; n <= 10000; n += 1) {
    const numbered = `${base} (${n})${ext}`;
    try {
      await fs.access(numbered);
    } catch {
      return numbered;
    }
  }
  throw new Error("No available file name found.");
}

// ponytail: dated names re-use the same week file; un-dated names auto-number so nothing is lost.
async function outputPathFor(
  directory: string,
  base: string,
  fallback: string,
  range: DateRange,
  autoDate: boolean,
  extension: string,
): Promise<string> {
  const target = path.join(directory, `${buildOutputFileName(base, range, autoDate, fallback)}${extension}`);
  return autoDate ? target : nextAvailablePath(target);
}

async function reviseReportFile(
  context: vscode.ExtensionContext,
  options: {
    reviseFile: string;
    extraPrompt: string;
    provider: LLMProvider | undefined;
    apiKey: string | undefined;
    settings: Settings;
    styleGuideContent: string | undefined;
    styleMode: StyleMode;
  },
): Promise<void> {
  const { reviseFile, extraPrompt, provider, apiKey, settings, styleGuideContent, styleMode } = options;
  let original: string;
  try {
    original = await fs.readFile(reviseFile, "utf8");
  } catch {
    await context.globalState.update("weeklyReport.reviseFilePath", "");
    void vscode.window.showWarningMessage(t(uiLang(), "exReviseGone"));
    return;
  }
  if (!/\.html$/i.test(reviseFile) || !/^<!DOCTYPE html>/i.test(original.trim()) || !/<\/html>\s*$/i.test(original)) {
    void vscode.window.showWarningMessage(t(uiLang(), "exReviseBadFile"));
    return;
  }
  if (!extraPrompt) {
    void vscode.window.showWarningMessage(t(uiLang(), "exNeedPrompt"));
    return;
  }
  if (!provider) {
    void vscode.window.showInformationMessage(t(uiLang(), "exNeedProv"));
    return;
  }
  const range = resolveDateRange(settings.days, settings.startDate, settings.endDate);
  const confirm = await vscode.window.showInformationMessage(
    fill(t(uiLang(), "exReviseConfirm"), { f: path.basename(reviseFile), p: provider.name }),
    { modal: false },
    "Revise",
    "Cancel",
  );
  if (confirm !== "Revise") {
    return;
  }
  await pushPromptHistory(context, extraPrompt);
  // ponytail: browser-chat UX, clear sent prompt but keep history for reuse.
  await context.globalState.update("weeklyReport.extraPrompt", "");
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "Weekly Report: Revise",
      cancellable: false,
    },
    async (progress) => {
      progress.report({ message: "Reading selected report", increment: 10 });
      progress.report({ message: "Revising with AI", increment: 70 });
      const stopTicker = startElapsedTicker(progress, "Revising with AI");
      let revised: string | undefined;
      try {
        revised = await refineReportHtml({
          provider,
          apiKey,
          html: original,
          styleGuide: styleGuideContent,
          styleMode,
          extraPrompt,
          range,
          language: settings.reportLanguage,
        });
      } catch (error) {
        void vscode.window.showWarningMessage(
          fill(t(uiLang(), "exReviseFail"), { p: provider.name, e: errorMessage(error) }),
        );
      } finally {
        stopTicker();
      }
      if (!revised) {
        return;
      }
      const activeMatch = original.match(/data-active-projects="(\d+)"/);
      const errors = activeMatch
        ? validateReportHtml(revised, Number(activeMatch[1]))
        : (/^<!DOCTYPE html>/i.test(revised.trim()) && /<\/html>\s*$/i.test(revised)
          ? []
          : ["Revised output is not a complete HTML document."]);
      progress.report({ message: "Writing revised report", increment: 20 });
      if (errors.length > 0) {
        void vscode.window.showWarningMessage(
          fill(t(uiLang(), "exReviseBad"), { p: provider.name, e: errors.join(" ") }),
        );
        return;
      }
      const ext = path.extname(reviseFile);
      const outPath = await nextAvailablePath(
        path.join(path.dirname(reviseFile), `${path.basename(reviseFile, ext)} (revise)${ext}`),
      );
      await fs.writeFile(outPath, revised, "utf8");
      await context.globalState.update("weeklyReport.latestReportPath", outPath);
      if (settings.openAfterGenerate) {
        await vscode.env.openExternal(vscode.Uri.file(outPath));
      }
      const action = await vscode.window.showInformationMessage(fill(t(uiLang(), "exRevisedSaved"), { x: outPath }), "Open Report", "Open Folder");
      if (action === "Open Report") {
        await vscode.env.openExternal(vscode.Uri.file(outPath));
      } else if (action === "Open Folder") {
        await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(outPath));
      }
    },
  );
}

function chooseFoldersAndGenerate(context: vscode.ExtensionContext): void {
  const settings = readSettings();
  if (settings.scanFolders.length > 0) {
    // Scan folders already configured: generate directly from settings, skip the picker.
    void generateWeeklyReport(context);
    return;
  }
  openProjectPicker(
    settings.maxDepth,
    settings.outputFolder,
    (repositories, outputFolder) => generateWeeklyReport(context, repositories, outputFolder),
  );
}

async function generateWeeklyReport(
  context: vscode.ExtensionContext,
  selectedFolders?: string[],
  selectedOutputFolder?: string,
  auto = false,
): Promise<void> {
  try {
    let settings = readSettings();
    let scanFolders = selectedFolders ?? settings.scanFolders;
    if (scanFolders.length === 0) {
      const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
      if (workspaceFolder) {
        scanFolders = [workspaceFolder];
      } else if (auto) {
        void vscode.window.showWarningMessage(t(uiLang(), "exSchedSkip"));
        return;
      } else {
        const selected = await selectScanFolders();
        if (!selected || selected.length === 0) {
          return;
        }
        scanFolders = selected;
      }
    }

    const useStyleGuide = context.globalState.get<boolean>("weeklyReport.styleGuideEnabled", true);
    let styleGuideContent: string | undefined;
    let guideName = "none (AI minimal)";
    if (useStyleGuide) {
      const activeGuideId = context.globalState.get<string | undefined>("weeklyReport.activeStyleGuideId");
      const record = activeGuideId
        ? (await listGuideRecords(context)).find((guide) => guide.id === activeGuideId)
        : undefined;
      if (record) {
        guideName = record.name;
        try {
          styleGuideContent = await fs.readFile(record.path, "utf8");
        } catch {
          guideName = "none (AI minimal)";
          void vscode.window.showWarningMessage(t(uiLang(), "exGuideUnread"));
        }
      }
    }
    // off = checkbox unticked (AI designs freely); none = ticked but no guide (AI minimal warm); guide = use saved guide.
    const styleMode: StyleMode = !useStyleGuide ? "off" : styleGuideContent ? "guide" : "none";
    if (styleMode === "none") {
      guideName = "none (AI minimal warm)";
    }

    // ponytail: auto mode never revises and never prompts — default provider or deterministic only.
    // Home-tab selection wins for manual runs; unset/deleted falls back to the QuickPick.
    const homeId = auto ? "" : context.globalState.get<string>("weeklyReport.homeProviderId", "");
    const home = homeId ? listProviders(context).find((item) => item.id === homeId) : undefined;
    const provider = auto ? await defaultProvider(context) : home ?? await pickProvider(context);
    const apiKey = provider ? await providerApiKey(context, provider) : undefined;
    const extraPrompt = context.globalState.get<string>("weeklyReport.extraPrompt", "").trim();

    const reviseFile = context.globalState.get<string>("weeklyReport.reviseFilePath", "");
    if (reviseFile && !auto) {
      await reviseReportFile(context, {
        reviseFile,
        extraPrompt,
        provider,
        apiKey,
        settings,
        styleGuideContent,
        styleMode,
      });
      return;
    }

    if (!settings.generateHtml && !settings.generateMd && !settings.generatePdf && !settings.generateJson && !settings.generateCsv) {
      void vscode.window.showWarningMessage(t(uiLang(), "exNeedOut"));
      return;
    }
    // PDF is rendered from the HTML file, so it enables HTML automatically.
    const generateHtml = settings.generateHtml || settings.generatePdf;

    const range = resolveDateRange(settings.days, settings.startDate, settings.endDate);
    if (!auto) {
      const confirm = await vscode.window.showInformationMessage(
        `${t(uiLang(), "exConfirm")}\n${scanFolders.length} folder(s) · ${range.start}–${range.end} · Guide: ${guideName} · AI: ${provider ? provider.name : "off"}`,
        { modal: false },
        "Generate",
        "Cancel",
      );
      if (confirm !== "Generate") {
        return;
      }
    }
    if (extraPrompt) {
      await pushPromptHistory(context, extraPrompt);
    }
    // ponytail: browser-chat UX, clear sent prompt but keep history for reuse.
    await context.globalState.update("weeklyReport.extraPrompt", "");

    const generated = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: "Weekly Report",
        cancellable: false,
      },
      async (progress) => {
        let pendingIncrement = 0;
        const step = (message: string, weight: number) => {
          const increment = weight + pendingIncrement;
          pendingIncrement = 0;
          progress.report({ message, increment });
        };
        const skip = (weight: number) => {
          pendingIncrement += weight;
        };
        step("Starting report generation", 5);

        step("Checking Git", 5);
        await assertGitAvailable(settings.gitPath);

        let scan: ScanResult;
        let attempt = 0;
        step("Scanning Git repositories", 30);
        do {
          attempt += 1;
          scan = await runScan(settings, scanFolders, range, progress);
          if (scan.warnings.length > 0 && attempt < 2) {
            progress.report({ message: `Rescanning after ${scan.warnings.length} scan warning(s) (${attempt}/2)` });
          }
        } while (scan.warnings.length > 0 && attempt < 2);

        updateScanResult(scanFolders, scan.discovered, scan.activeRepositories, scan.warnings);

        if (scan.warnings.length > 0) {
          return { warnings: scan.warnings, reportPath: "", promptPath: "", jsonPath: "", csvPath: "", activeRepositories: [], aborted: true };
        }
        if (scan.activeRepositories.every((repository) => repository.commits.length === 0)) {
          return { warnings: scan.warnings, reportPath: "", promptPath: "", jsonPath: "", csvPath: "", activeRepositories: scan.activeRepositories };
        }

        progress.report({ message: `Found ${scan.activeRepositories.length} active projects` });
        step("Preparing output folder", 10);
        const reportDirectory = selectedOutputFolder
          ? path.resolve(selectedOutputFolder)
          : path.join(resolveOutputFolder(settings.outputFolder), range.end.slice(0, 4));
        await fs.mkdir(reportDirectory, { recursive: true });

        let reportPath = "";
        if (generateHtml) {
          step("Generating and validating HTML", 15);
          reportPath = await outputPathFor(
            reportDirectory,
            settings.htmlFileName,
            "weekly_report",
            range,
            settings.autoDate,
            ".html",
          );
          // Styling comes only from the active guide's ```css block; no separate CSS file.
          let styles: string | undefined;
          if (styleGuideContent) {
            const css = extractCssFromGuide(styleGuideContent);
            if (css.length > MAX_GUIDE_CSS_BYTES) {
              void vscode.window.showWarningMessage(t(uiLang(), "exCssBig"));
            } else if (css) {
              styles = css;
            }
          }
          const weekPickerEnabled = isWeekPickerConfigured(settings.reportBaseUrl, settings.reportIndexPath);
          const weekPickerHtml = weekPickerEnabled
            ? renderWeekPicker(
              path.basename(reportPath),
              thaiWeekLabel(range),
              await readReportIndex(settings.reportIndexPath),
              settings.reportBaseUrl,
            )
            : "";
          const html = renderReport(range, scan.activeRepositories, settings.reportLanguage, undefined, styles, {
            weekPickerHtml,
          });
          const validationErrors = validateReportHtml(html, scan.activeRepositories.length, weekPickerEnabled);
          if (validationErrors.length > 0) {
            throw new Error(`Report validation failed: ${validationErrors.join(" ")}`);
          }
          await fs.writeFile(reportPath, html, "utf8");
          await context.globalState.update("weeklyReport.latestReportPath", reportPath);

          if (provider) {
            step("Refining report with AI", 15);
            const stopTicker = startElapsedTicker(progress, "Refining report with AI");
            let refineHtml: string | undefined;
            try {
            refineHtml = await refineReportHtml({
              provider,
              apiKey,
              html,
              styleGuide: styleGuideContent,
              styleMode,
              extraPrompt: extraPrompt || undefined,
              range,
              language: settings.reportLanguage,
            });
            } catch (error) {
              void vscode.window.showWarningMessage(
                fill(t(uiLang(), "exRefineFail"), { p: provider.name, e: errorMessage(error) }),
              );
            }
            stopTicker();
            if (refineHtml) {
              const errors = validateReportHtml(refineHtml, scan.activeRepositories.length, weekPickerEnabled);
              if (errors.length === 0) {
                await fs.writeFile(reportPath, refineHtml, "utf8");
              } else {
                void vscode.window.showWarningMessage(
                  fill(t(uiLang(), "exRefineBad"), { p: provider.name, e: errors.join(" ") }),
                );
              }
            }
          } else {
            skip(15);
            if (listProviders(context).length === 0) {
              void vscode.window.showInformationMessage(t(uiLang(), "exNoProv"));
            } else {
              outputChannel.appendLine("AI refinement skipped by user (Esc). Kept the deterministic report.");
            }
          }
          if (weekPickerEnabled) {
            try {
              await appendReportIndex(path.basename(reportPath), settings.reportIndexPath);
            } catch (error) {
              outputChannel.appendLine(`Report index update failed: ${errorMessage(error)}`);
            }
          }
        } else {
          skip(30);
        }

        if (settings.generatePdf && reportPath) {
          step("Exporting PDF report", 5);
          try {
            const pdfPath = await outputPathFor(
              reportDirectory,
              settings.pdfFileName,
              "weekly_report",
              range,
              settings.autoDate,
              ".pdf",
            );
            await exportPdf(await findChromium(), reportPath, pdfPath);
          } catch (error) {
            void vscode.window.showWarningMessage(
              fill(t(uiLang(), "exPdfFail"), { e: errorMessage(error) }),
            );
          }
        } else {
          skip(5);
        }

        let promptPath = "";
        if (settings.generatePrompt) {
          step("Preparing Kilo Code context", 5);
          promptPath = path.join(
            reportDirectory,
            `weekly-report-prompt_${range.start}_${range.end}.md`,
          );
          await fs.writeFile(
            promptPath,
            buildKiloPrompt(range, scan.activeRepositories, settings.reportLanguage, reportPath, styleGuideContent, styleMode, extraPrompt || undefined),
            "utf8",
          );
        } else {
          skip(5);
        }

        if (settings.generateMd) {
          step("Writing Git log summary", 5);
          const summaryPath = await outputPathFor(
            reportDirectory,
            settings.mdFileName,
            "weekly_summary",
            range,
            settings.autoDate,
            ".md",
          );
          await fs.writeFile(
            summaryPath,
            buildGitLogSummary(range, scan.activeRepositories, settings.reportLanguage),
            "utf8",
          );
        } else {
          skip(5);
        }

        let jsonPath = "";
        if (settings.generateJson) {
          step("Writing JSON data export", 3);
          jsonPath = await outputPathFor(
            reportDirectory,
            settings.jsonFileName,
            "weekly_report_data",
            range,
            settings.autoDate,
            ".json",
          );
          await fs.writeFile(jsonPath, buildReportJson(range, scan.activeRepositories), "utf8");
        } else {
          skip(3);
        }

        let csvPath = "";
        if (settings.generateCsv) {
          step("Writing CSV data export", 2);
          csvPath = await outputPathFor(
            reportDirectory,
            settings.csvFileName,
            "weekly_report_data",
            range,
            settings.autoDate,
            ".csv",
          );
          await fs.writeFile(csvPath, buildReportCsv(range, scan.activeRepositories), "utf8");
        } else {
          skip(2);
        }

        const tail = 5 + pendingIncrement;
        pendingIncrement = 0;
        progress.report({ message: "Finalizing report", increment: tail });

        return { warnings: scan.warnings, reportPath, promptPath, jsonPath, csvPath, activeRepositories: scan.activeRepositories };
      },
    );

    if (generated.aborted) {
      const detail = generated.warnings.slice(0, 5);
      const suffix = generated.warnings.length > detail.length
        ? fill(t(uiLang(), "exMore"), { n: generated.warnings.length - detail.length })
        : "";
      const message = [
        "Scan issues remain after retrying. Report was not created.",
        "",
        ...detail.map((warning) => `• ${warning}`),
        suffix,
        "",
        suggestWarningsFix(generated.warnings),
        "",
        t(uiLang(), "exRetry"),
      ].filter(Boolean).join("\n");
      const action = await vscode.window.showWarningMessage(
        message,
        { modal: false },
        "Show Scan Result",
      );
      if (action === "Show Scan Result") {
        showScanResult();
      }
      return;
    }
    if (!generated.reportPath && !generated.jsonPath && !generated.csvPath) {
      // ponytail: zero-commit early return writes nothing — say so instead of "generated".
      if (reportTotals(generated.activeRepositories).commits === 0) {
        void vscode.window.showInformationMessage(
          fill(t(uiLang(), "exNoCommits"), { n: settings.days }),
        );
      } else if (!generateHtml) {
        void vscode.window.showInformationMessage(
          t(uiLang(), settings.generateMd ? "exMdOnly" : "exDataOnly"),
        );
      } else {
        void vscode.window.showWarningMessage(t(uiLang(), "exNoHtmlOut"));
      }
      return;
    }

    // ponytail: scheduled runs never pop a browser on their own.
    if (settings.openAfterGenerate && !auto && generated.reportPath) {
      await vscode.env.openExternal(vscode.Uri.file(generated.reportPath));
    }

    let handedToKilo = false;
    if (generated.promptPath) {
      try {
        handedToKilo = await handoffToKilo(generated.promptPath);
      } catch (error) {
        void vscode.window.showWarningMessage(
          fill(t(uiLang(), "exHandoffFail"), { e: errorMessage(error) }),
        );
      }
    }

    if (generated.warnings.length > 0) {
      void vscode.window.showWarningMessage(
        fill(t(uiLang(), "exWarnCreated"), { n: generated.warnings.length }),
      );
    }

    const totals = reportTotals(generated.activeRepositories);
    const displayPath = generated.reportPath || generated.jsonPath || generated.csvPath;
    const message = handedToKilo
      ? fill(t(uiLang(), "exDoneKilo"), { n: totals.commits })
      : fill(t(uiLang(), "exDonePath"), { n: totals.commits, p: displayPath });
    const action = await vscode.window.showInformationMessage(message, "Open Report", "Open Folder");
    if (displayPath) {
      if (action === "Open Report") {
        await vscode.env.openExternal(vscode.Uri.file(displayPath));
      } else if (action === "Open Folder") {
        await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(displayPath));
      }
    }
  } catch (error) {
    void vscode.window.showErrorMessage(fill(t(uiLang(), "exFailed"), { e: errorMessage(error) }));
  }
}

async function runScan(
  settings: Settings,
  scanFolders: string[],
  range: ReturnType<typeof resolveDateRange>,
  progress: vscode.Progress<{ message?: string }>,
): Promise<ScanResult> {
  progress.report({ message: "Scanning repositories" });
  const discovered = await findGitRepositories(scanFolders, settings.maxDepth);
  const warnings = [...discovered.warnings];
  const activeRepositories: RepositoryData[] = [];

  for (let index = 0; index < discovered.repositories.length; index += 1) {
    const repositoryPath = discovered.repositories[index];
    progress.report({
      message: `Collecting Git activity (${index + 1}/${discovered.repositories.length})`,
    });
    try {
      const repository = await collectRepository(repositoryPath, {
        gitPath: settings.gitPath,
        range,
        authorMode: settings.authorMode,
        authorEmails: settings.authorEmails,
        includeMergeCommits: settings.includeMergeCommits,
        includeGitStats: settings.includeGitStats,
        includeChangedFiles: settings.includeChangedFiles,
      });
      if (repository.commits.length > 0 || !settings.skipEmptyRepositories) {
        activeRepositories.push(repository);
      }
    } catch (error) {
      warnings.push(`${repositoryPath}: ${errorMessage(error)}`);
    }
  }

  return { discovered: discovered.repositories, activeRepositories, warnings };
}

async function handoffToKilo(promptPath: string): Promise<boolean> {
  const kilo = vscode.extensions.getExtension("kilocode.kilo-code");
  if (!kilo) {
    void vscode.window.showWarningMessage(t(uiLang(), "exKiloMissing"));
    return false;
  }

  await kilo.activate();
  const commands = await vscode.commands.getCommands(true);
  if (!commands.includes("kilo-code.new.addToContext")) {
    void vscode.window.showWarningMessage(t(uiLang(), "exKiloNoApi"));
    return false;
  }

  const document = await vscode.workspace.openTextDocument(promptPath);
  const editor = await vscode.window.showTextDocument(document, { preview: false });
  editor.selection = new vscode.Selection(document.positionAt(0), document.positionAt(document.getText().length));
  await vscode.commands.executeCommand("kilo-code.new.addToContext");
  await vscode.commands.executeCommand("kilo-code.new.focusChatInput");
  return true;
}

async function openLatestReport(context: vscode.ExtensionContext): Promise<void> {
  const reportPath = context.globalState.get<string>("weeklyReport.latestReportPath");
  if (!reportPath) {
    void vscode.window.showInformationMessage(t(uiLang(), "exNoReport"));
    return;
  }
  try {
    await fs.access(reportPath);
    await vscode.env.openExternal(vscode.Uri.file(reportPath));
  } catch {
    void vscode.window.showWarningMessage(fill(t(uiLang(), "exLatestGone"), { x: reportPath }));
  }
}

async function selectScanFolders(): Promise<string[] | undefined> {
  const selected = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: true,
    openLabel: t(uiLang(), "exScanLabel"),
  });
  if (!selected) {
    return undefined;
  }
  const folders = selected.map((uri) => uri.fsPath);
  await vscode.workspace.getConfiguration("weeklyReport").update(
    "scan.folders",
    folders,
    vscode.ConfigurationTarget.Global,
  );
  void vscode.window.showInformationMessage(fill(t(uiLang(), "exScanInfo"), { n: folders.length }));
  return folders;
}

function showScanResult(): void {
  outputChannel.clear();
  outputChannel.appendLine("Weekly Report Scan Result");
  outputChannel.appendLine("");
  for (const line of lastScanLines) {
    outputChannel.appendLine(line);
  }
  outputChannel.show(true);
}

function updateScanResult(
  scanFolders: string[],
  discovered: string[],
  active: RepositoryData[],
  warnings: string[],
): void {
  const activePaths = new Map(active.map((repository) => [path.resolve(repository.path), repository]));
  lastScanLines = [
    ...scanFolders.map((folder) => `Scanning: ${folder}`),
    "",
    ...discovered.map((repositoryPath) => {
      const repository = activePaths.get(path.resolve(repositoryPath));
      return repository
        ? `✓ ${repository.name} — ${repository.commits.length} commits`
        : `- ${path.basename(repositoryPath)} — skipped`;
    }),
    "",
    `Repositories found: ${discovered.length}`,
    `Active projects: ${active.length}`,
    `Total commits: ${reportTotals(active).commits}`,
  ];
  if (warnings.length > 0) {
    lastScanLines.push("", "Warnings:", ...warnings.map((warning) => `! ${warning}`));
  }
}

function suggestWarningsFix(warnings: string[]): string {
  const missingFolders = warnings
    .filter((warning) => warning.startsWith("Scan folder not found:"))
    .map((warning) => warning.replace(/^Scan folder not found:\s*/, ""));
  if (missingFolders.length > 0) {
    return fill(t(uiLang(), "exNoFolder"), { x: missingFolders.join(", ") });
  }
  const notDirFolder = warnings
    .filter((warning) => warning.startsWith("Scan folder is not a directory:"))
    .map((warning) => warning.replace(/^Scan folder is not a directory:\s*/, ""));
  if (notDirFolder.length > 0) {
    return fill(t(uiLang(), "exNotDir"), { x: notDirFolder.join(", ") });
  }
  const cannotScan = warnings.filter((warning) => warning.startsWith("Cannot scan "));
  if (cannotScan.length > 0) {
    return t(uiLang(), "exNoAccess");
  }
  const noEmail = warnings.filter((warning) => warning.includes("No author email configured"));
  if (noEmail.length > 0) {
    return t(uiLang(), "exNoEmail");
  }
  return t(uiLang(), "exScanFix");
}

async function findChromium(): Promise<string> {
  // Standard install folders first: on Windows the browser directory is
  // usually not on PATH, so `where` alone misses it.
  for (const candidate of chromiumPaths()) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // Try the next candidate.
    }
  }
  const probe = process.platform === "win32" ? "where" : "which";
  for (const name of chromiumNames()) {
    try {
      const output = await runCommand(probe, [name]);
      const resolved = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)[0];
      if (resolved) {
        return resolved;
      }
    } catch {
      // Try the next candidate.
    }
  }
  throw new Error("no headless browser found (Edge/Chrome/Chromium).");
}

function chromiumPaths(): string[] {
  if (process.platform === "win32") {
    const roots = [
      process.env["ProgramFiles"] ?? "C:\\Program Files",
      process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)",
      process.env["LOCALAPPDATA"] ?? "",
    ].filter((root) => root !== "");
    const products = [
      "Microsoft\\Edge\\Application\\msedge.exe",
      "Google\\Chrome\\Application\\chrome.exe",
      "Chromium\\Application\\chrome.exe",
    ];
    return roots.flatMap((root) => products.map((product) => path.join(root, product)));
  }
  if (process.platform === "darwin") {
    return [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ];
  }
  return [
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
  ];
}

function chromiumNames(): string[] {
  return process.platform === "win32"
    ? ["msedge.exe", "chrome.exe", "chromium.exe"]
    : ["chromium", "google-chrome", "microsoft-edge"];
}

function runCommand(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { encoding: "utf8", windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(stderr.trim() || error.message));
        return;
      }
      resolve(stdout);
    });
  });
}

async function exportPdf(browser: string, htmlPath: string, pdfPath: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    execFile(
      browser,
      buildPrintToPdfArgs(pdfPath, htmlPath),
      { windowsHide: true, timeout: 120000 },
      (error, _stdout, stderr) => {
        if (error) {
          reject(new Error(String(stderr).trim() || error.message));
          return;
        }
        resolve();
      },
    );
  });
  // Headless Edge may delegate to a running instance and exit before the
  // file lands, so poll briefly instead of failing on the first check.
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      await fs.access(pdfPath);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error("browser exited without writing the PDF file.");
}

function readSettings(): Settings {
  const configuration = vscode.workspace.getConfiguration("weeklyReport");
  const get = <T>(newKey: string, oldKey: string, defaultValue: T): T =>
    migratedSetting(configuration, newKey, oldKey, defaultValue);
  return {
    scanFolders: get<string[]>("scan.folders", "scanFolders", []),
    days: get<number>("period.days", "days", 7),
    authorMode: get<AuthorMode>("scan.authorMode", "authorMode", "gitConfig"),
    authorEmails: get<string[]>("scan.authorEmails", "authorEmails", []),
    maxDepth: get<number>("scan.maxDepth", "maxDepth", 3),
    includeMergeCommits: get<boolean>("scan.includeMergeCommits", "includeMergeCommits", false),
    outputFolder: get<string>("output.folder", "outputFolder", ""),
    openAfterGenerate: get<boolean>("output.openAfterGenerate", "openAfterGenerate", true),
    reportLanguage: get<ReportLanguage>("output.language", "reportLanguage", "th"),
    includeGitStats: get<boolean>("scan.includeGitStats", "includeGitStats", true),
    includeChangedFiles: get<boolean>("scan.includeChangedFiles", "includeChangedFiles", true),
    skipEmptyRepositories: get<boolean>("scan.skipEmptyRepositories", "skipEmptyRepositories", true),
    gitPath: get<string>("scan.gitPath", "gitPath", "git"),
    startDate: get<string>("period.startDate", "startDate", ""),
    endDate: get<string>("period.endDate", "endDate", ""),
    generateHtml: get<boolean>("output.generateHtml", "generateHtml", true),
    generateMd: get<boolean>("output.generateMd", "generateMd", true),
    generatePrompt: get<boolean>("output.generatePrompt", "generatePrompt", true),
    generatePdf: get<boolean>("output.generatePdf", "generatePdf", false),
    generateJson: configuration.get<boolean>("output.generateJson", false),
    generateCsv: configuration.get<boolean>("output.generateCsv", false),
    autoDate: configuration.get<boolean>("output.autoDate", true),
    htmlFileName: get<string>("output.htmlFileName", "htmlFileName", "weekly_report"),
    mdFileName: get<string>("output.mdFileName", "mdFileName", "weekly_summary"),
    pdfFileName: get<string>("output.pdfFileName", "pdfFileName", "weekly_report"),
    jsonFileName: configuration.get<string>("output.jsonFileName", "weekly_report_data"),
    csvFileName: configuration.get<string>("output.csvFileName", "weekly_report_data"),
    reportBaseUrl: get<string>("output.reportBaseUrl", "reportBaseUrl", ""),
    reportIndexPath: get<string>("output.reportIndexPath", "reportIndexPath", ""),
    schedEnabled: configuration.get<boolean>("schedule.enabled", false),
    schedWeekday: configuration.get<string>("schedule.weekday", "friday"),
    schedTime: configuration.get<string>("schedule.time", "17:00"),
  };
}

// ponytail: single timer, re-armed after each run and on config change; missed runs are skipped.
function startScheduler(context: vscode.ExtensionContext): void {
  let timer: NodeJS.Timeout | undefined;
  const arm = (): void => {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    const settings = readSettings();
    if (!settings.schedEnabled) {
      return;
    }
    const delay = nextScheduleDelay(new Date(), settings.schedWeekday, settings.schedTime);
    if (delay === undefined) {
      return;
    }
    timer = setTimeout(() => {
      void (async () => {
        try {
          await generateWeeklyReport(context, undefined, undefined, true);
        } finally {
          arm();
        }
      })();
    }, delay);
  };
  context.subscriptions.push({ dispose: () => { if (timer) { clearTimeout(timer); } } });
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("weeklyReport.schedule")) {
        arm();
      }
    }),
  );
  arm();
}

async function pushPromptHistory(context: vscode.ExtensionContext, prompt: string): Promise<void> {
  const KEY = "weeklyReport.extraPromptHistory";
  const history = context.globalState.get<string[]>(KEY, []);
  if (history[history.length - 1] === prompt) {
    return;
  }
  await context.globalState.update(KEY, [...history, prompt].slice(-3));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function maybeShowOnboarding(
  context: vscode.ExtensionContext,
  setupViewProvider: SetupViewProvider,
): Promise<void> {
  try {
    const dismissed = context.globalState.get<boolean>("weeklyReport.onboardingDismissed", false);
    const configured = readSettings().scanFolders.length > 0 || listProviders(context).length > 0;
    if (dismissed || configured) {
      return;
    }
    const action = await vscode.window.showInformationMessage(
      t(uiLang(), "exObMsg"),
      "Open Setup",
      "Later",
    );
    if (action === "Open Setup") {
      await vscode.commands.executeCommand("weeklyReport.setup.focus");
    } else {
      await context.globalState.update("weeklyReport.onboardingDismissed", true);
    }
  } catch (error) {
    void vscode.window.showErrorMessage(fill(t(uiLang(), "exObFail"), { e: errorMessage(error) }));
  }
}

async function detectAuthorEmail(): Promise<void> {
  try {
    const settings = readSettings();
    if (settings.scanFolders.length === 0) {
      void vscode.window.showWarningMessage(t(uiLang(), "exNeedScan"));
      return;
    }
    const discovered = await findGitRepositories(settings.scanFolders, settings.maxDepth);
    const emails = await collectAuthorEmails(settings.gitPath, discovered.repositories);
    if (emails.length === 0) {
      void vscode.window.showWarningMessage(t(uiLang(), "exNoEmails"));
      return;
    }
    const picked = await vscode.window.showQuickPick(
      [...emails, "…"].map((email) => ({ label: email, email })),
      { title: "Detect Author Email", placeHolder: t(uiLang(), "exDetectPlace") },
    );
    if (!picked || picked.email === "…") {
      return;
    }
    const configuration = vscode.workspace.getConfiguration("weeklyReport");
    await configuration.update("scan.authorMode", "manual", vscode.ConfigurationTarget.Global);
    await configuration.update("scan.authorEmails", [picked.email], vscode.ConfigurationTarget.Global);
    void vscode.window.showInformationMessage(fill(t(uiLang(), "exEmailSet"), { e: picked.email }));
  } catch (error) {
    void vscode.window.showErrorMessage(fill(t(uiLang(), "exDetectFail"), { e: errorMessage(error) }));
  }
}

let previewPanel: vscode.WebviewPanel | undefined;

async function previewLatestReport(context: vscode.ExtensionContext): Promise<void> {
  try {
    const settings = readSettings();
    const files = await collectReportFiles(
      resolveOutputFolder(settings.outputFolder),
      context.globalState.get<string>("weeklyReport.latestReportPath"),
    );
    if (files.length === 0) {
      void vscode.window.showInformationMessage(t(uiLang(), "exNoReport"));
      return;
    }

    const picked = await vscode.window.showQuickPick(
      files.map((full) => ({
        label: path.basename(full),
        description: full,
        file: full,
      })),
      { title: t(uiLang(), "exPvTitle"), placeHolder: t(uiLang(), "exPvPlace") },
    );
    if (!picked) {
      return;
    }
    const targetPath = picked.file;
    const directory = path.dirname(targetPath);

    if (picked.file.endsWith(".html")) {
      if (previewPanel) {
        previewPanel.reveal(vscode.ViewColumn.Beside);
      } else {
        previewPanel = vscode.window.createWebviewPanel(
          "weeklyReport.reportPreview",
          path.basename(picked.file),
          vscode.ViewColumn.Beside,
          { enableScripts: true },
        );
        previewPanel.onDidDispose(() => {
          previewPanel = undefined;
        });
      }
      let html: string;
      let csp: string;
      if ((html = await fs.readFile(targetPath, "utf8")).includes('href="./weekly-report-style-guide.css"')) {
        const cssUri = previewPanel.webview.asWebviewUri(
          vscode.Uri.file(path.join(directory, "weekly-report-style-guide.css")),
        );
        html = html.replace('href="./weekly-report-style-guide.css"', `href="${cssUri.toString()}"`);
        csp = `default-src 'none'; style-src ${cssUri.toString()} 'unsafe-inline' https://fonts.googleapis.com; script-src 'unsafe-inline'; img-src data:; font-src https://fonts.gstatic.com data:;`;
      } else {
        csp = `default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; script-src 'unsafe-inline'; img-src data:; font-src https://fonts.gstatic.com data:;`;
      }
      previewPanel.webview.html = html.replace(/<head>(?=.)/i, () => `<head>\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`);
    } else {
      const document = await vscode.workspace.openTextDocument(targetPath);
      await vscode.window.showTextDocument(document, { preview: true });
    }
  } catch (error) {
    void vscode.window.showErrorMessage(fill(t(uiLang(), "exPvFail"), { e: errorMessage(error) }));
  }
}
