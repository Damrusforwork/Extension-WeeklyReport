import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import * as vscode from "vscode";
import { migratedSetting, resolveUserPath } from "./core";
import { t } from "./i18n";
import { uiLang } from "./uiLang";

const KEY = "scan.folders";
const LEGACY_KEY = "scanFolders";

function configuration(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("weeklyReport");
}

export function listScanFolders(): string[] {
  return migratedSetting(configuration(), KEY, LEGACY_KEY, []);
}

export function workspaceFolderPath(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

export async function pickFoldersPaths(): Promise<string[]> {
  const selected = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: true,
    openLabel: t(uiLang(), "foAddLabel"),
    title: t(uiLang(), "foAddTitle"),
  });
  return selected?.map((uri) => uri.fsPath) ?? [];
}

export async function addScanFolders(): Promise<void> {
  const paths = await pickFoldersPaths();
  if (paths.length === 0) {
    return;
  }
  const existing = new Map(listScanFolders().map((folder) => [canonical(folder), folder]));
  for (const folderPath of paths) {
    existing.set(canonical(folderPath), folderPath);
  }
  await configuration().update(KEY, [...existing.values()].sort((a, b) => a.localeCompare(b)), vscode.ConfigurationTarget.Global);
}

export async function removeScanFolder(folder: string): Promise<void> {
  await configuration().update(
    KEY,
    listScanFolders().filter((item) => item !== folder),
    vscode.ConfigurationTarget.Global,
  );
}

function canonical(value: string): string {
  return process.platform === "win32" ? value.toLowerCase() : value;
}

export function resolveOutputFolder(configured: string): string {
  return configured.trim()
    ? resolveConfiguredPath(configured)
    : path.join(os.homedir(), "weekly-reports");
}

export function resolveConfiguredPath(configured: string): string {
  const base = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
  return resolveUserPath(configured, base);
}

export async function collectReportFiles(
  outputFolder: string,
  latestReportPath: string | undefined,
  extensions = [".html", ".md"],
): Promise<string[]> {
  const candidates = new Map<string, string>();
  const collectFrom = async (directory: string): Promise<void> => {
    let files: string[];
    try {
      files = await fs.readdir(directory);
    } catch {
      return;
    }
    for (const file of files.filter((name) => extensions.some((ext) => name.endsWith(ext))).sort()) {
      const full = path.join(directory, file);
      if (!candidates.has(full)) {
        candidates.set(full, file);
      }
    }
  };
  await collectFrom(path.join(outputFolder, String(new Date().getFullYear())));
  await collectFrom(outputFolder);
  if (candidates.size === 0 && latestReportPath) {
    try {
      await fs.access(latestReportPath);
      await collectFrom(path.dirname(latestReportPath));
    } catch {
      // Latest report file is gone; nothing to collect from it.
    }
  }
  return [...candidates.keys()];
}