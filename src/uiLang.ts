import * as vscode from "vscode";
import { resolveUILanguage, UILanguage } from "./i18n";

// ponytail: single UI-language helper; UI follows the report language setting.
export function uiLang(): UILanguage {
  return resolveUILanguage(vscode.workspace.getConfiguration("weeklyReport").get<string>("output.language"));
}
