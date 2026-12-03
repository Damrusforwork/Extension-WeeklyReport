import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

export type AuthorMode = "gitConfig" | "manual" | "multiple";
export type ReportLanguage = "th" | "en";

export interface DateRange {
  start: string;
  end: string;
}

export interface CommitStats {
  filesChanged: number;
  insertions: number;
  deletions: number;
}

export interface CommitData {
  hash: string;
  date: string;
  author: string;
  email: string;
  subject: string;
  files: string[];
  stats: CommitStats;
}

export interface RepositoryData {
  name: string;
  path: string;
  branch: string;
  remote: string;
  commits: CommitData[];
}

export interface ScanRepositoriesResult {
  repositories: string[];
  warnings: string[];
}

export interface ReportIndexEntry {
  filename: string;
  label: string;
  endKey: number;
}

export interface TaskSubtask {
  text: string;
  pending?: boolean;
}

export type TaskStatus = "complete" | "testing" | "pending";

export interface TaskMapping {
  title: string;
  status: TaskStatus;
  group?: string;
  repos: string[];
  hashes: string[];
  subtasks: TaskSubtask[];
}

export interface RenderOptions {
  weekPickerHtml?: string;
  tasks?: TaskMapping[];
}

export interface CollectOptions {
  gitPath: string;
  range: DateRange;
  authorMode: AuthorMode;
  authorEmails: string[];
  includeMergeCommits: boolean;
  includeGitStats: boolean;
  includeChangedFiles: boolean;
}

const ignoredDirectories = new Set([".git", "node_modules", "dist", "build"]);
export const MAX_STYLE_GUIDE_BYTES = 2 * 1024 * 1024;

export function validateStyleGuideFile(filePath: string, size: number): string[] {
  const errors: string[] = [];
  if (path.extname(filePath).toLowerCase() !== ".md") {
    errors.push("Report Guide must be a .md file.");
  }
  if (size > MAX_STYLE_GUIDE_BYTES) {
    errors.push("Report Guide must not exceed 2 MB.");
  }
  return errors;
}

export function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function calculateDateRange(days: number, now = new Date()): DateRange {
  const safeDays = Math.max(1, Math.floor(days));
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(end);
  start.setDate(start.getDate() - (safeDays - 1));
  return { start: formatLocalDate(start), end: formatLocalDate(end) };
}

export function resolveDateRange(
  days: number,
  startDate?: string,
  endDate?: string,
  now = new Date(),
): DateRange {
  const validDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (startDate && endDate && validDate(startDate) && validDate(endDate) && startDate <= endDate) {
    return { start: startDate, end: endDate };
  }
  return calculateDateRange(days, now);
}

// ponytail: next auto-generate delay in ms; undefined = bad config (scheduler stays idle).
export function nextScheduleDelay(now: Date, weekday: string, time: string): number | undefined {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time.trim());
  if (!match) {
    return undefined;
  }
  const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const at = (base: Date): Date => {
    const target = new Date(base);
    target.setHours(hours, minutes, 0, 0);
    return target;
  };
  if (weekday === "everyday") {
    const target = at(now);
    if (target.getTime() <= now.getTime()) {
      target.setDate(target.getDate() + 1);
    }
    return target.getTime() - now.getTime();
  }
  const wanted = days.indexOf(weekday);
  if (wanted < 0) {
    return undefined;
  }
  const target = at(now);
  target.setDate(now.getDate() + ((wanted - now.getDay() + 7) % 7));
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 7);
  }
  return target.getTime() - now.getTime();
}

export function resolveUserPath(input: string, base = process.cwd()): string {
  const expanded = input === "~"
    ? os.homedir()
    : input.startsWith(`~${path.sep}`) || input.startsWith("~/")
      ? path.join(os.homedir(), input.slice(2))
      : input;
  return path.resolve(base, expanded);
}

export async function findGitRepositories(
  scanFolders: string[],
  maxDepth: number,
): Promise<ScanRepositoriesResult> {
  const repositories = new Set<string>();
  const warnings: string[] = [];

  const walk = async (directory: string, depth: number): Promise<void> => {
    let entries;
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
      warnings.push(`Cannot scan ${directory}: ${errorMessage(error)}`);
      return;
    }

    if (entries.some((entry) => entry.name === ".git")) {
      try {
        repositories.add(await fs.realpath(directory));
      } catch {
        repositories.add(path.resolve(directory));
      }
      // Do not stop here: keep walking so repositories nested inside a
      // container/empty repo are discovered as well.
    }

    if (depth >= maxDepth) {
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || ignoredDirectories.has(entry.name)) {
        continue;
      }
      await walk(path.join(directory, entry.name), depth + 1);
    }
  };

  for (const configuredFolder of scanFolders) {
    const folder = resolveUserPath(configuredFolder);
    try {
      const stat = await fs.stat(folder);
      if (!stat.isDirectory()) {
        warnings.push(`Scan folder is not a directory: ${folder}`);
        continue;
      }
    } catch {
      warnings.push(`Scan folder not found: ${folder}`);
      continue;
    }
    await walk(folder, 0);
  }

  return {
    repositories: [...repositories].sort((a, b) => a.localeCompare(b)),
    warnings,
  };
}

export function mergeRepositoryPaths(existing: string[], added: string[]): string[] {
  const repositories = new Map<string, string>();
  for (const repositoryPath of [...existing, ...added]) {
    const resolved = path.resolve(repositoryPath);
    const key = process.platform === "win32" ? resolved.toLowerCase() : resolved;
    if (!repositories.has(key)) {
      repositories.set(key, resolved);
    }
  }
  return [...repositories.values()].sort((a, b) => a.localeCompare(b));
}

export function parseGitLog(output: string): Omit<CommitData, "files" | "stats">[] {
  return output
    .split("\0")
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [hash, date, author, email, ...subject] = record.split("\x1f");
      if (!hash || !date || !author || !email) {
        throw new Error("Git returned an unexpected commit record.");
      }
      return { hash, date, author, email, subject: subject.join("\x1f") };
    });
}

export function parseNumstat(output: string): { files: string[]; stats: CommitStats } {
  const files: string[] = [];
  let insertions = 0;
  let deletions = 0;

  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    const [added, removed, ...fileParts] = line.split("\t");
    if (fileParts.length === 0) {
      continue;
    }
    files.push(fileParts.join("\t"));
    insertions += /^\d+$/.test(added) ? Number(added) : 0;
    deletions += /^\d+$/.test(removed) ? Number(removed) : 0;
  }

  return {
    files,
    stats: { filesChanged: files.length, insertions, deletions },
  };
}

export async function assertGitAvailable(gitPath: string): Promise<string> {
  return (await runGit(gitPath, ["--version"])).trim();
}

export async function collectAuthorEmails(
  gitPath: string,
  repositoryPaths: string[],
): Promise<string[]> {
  const emails = new Set<string>();
  for (const repositoryPath of repositoryPaths) {
    try {
      const output = await runGit(gitPath, ["log", "--format=%ae"], repositoryPath);
      for (const line of output.split(/\r?\n/)) {
        const email = line.trim().toLowerCase();
        if (email) {
          emails.add(email);
        }
      }
    } catch {
      // Skip repositories that do not expose git history.
    }
  }
  return [...emails].sort((a, b) => a.localeCompare(b));
}

export async function collectRepository(
  repositoryPath: string,
  options: CollectOptions,
): Promise<RepositoryData> {
  let root: string;
  try {
    root = (await runGit(options.gitPath, ["rev-parse", "--show-toplevel"], repositoryPath)).trim();
  } catch {
    return {
      name: path.basename(repositoryPath),
      path: repositoryPath,
      branch: "",
      remote: "",
      commits: [],
    };
  }
  const configuredEmails = options.authorEmails.map((email) => email.trim().toLowerCase()).filter(Boolean);
  let emails = configuredEmails;

  if (options.authorMode === "gitConfig") {
    const configuredEmail = await runGitOptional(options.gitPath, ["config", "user.email"], root);
    emails = configuredEmail.trim() ? [configuredEmail.trim().toLowerCase()] : [];
  }
  if (emails.length === 0) {
    throw new Error(`No author email configured for ${root}.`);
  }

  const logArgs = [
    "log",
    `--since=${options.range.start} 00:00:00`,
    `--until=${options.range.end} 23:59:59`,
    "--date=iso-strict",
    "--format=%H%x1f%aI%x1f%an%x1f%ae%x1f%s%x00",
  ];
  if (!options.includeMergeCommits) {
    logArgs.push("--no-merges");
  }

  let rawCommits;
  try {
    rawCommits = parseGitLog(await runGit(options.gitPath, logArgs, root));
  } catch {
    // Repository exists but has no commits yet; treat it as empty.
    return { name: path.basename(root), path: root, branch: "", remote: "", commits: [] };
  }
  const matchingCommits = rawCommits.filter((commit) => emails.includes(commit.email.toLowerCase()));
  const commits: CommitData[] = [];

  for (const commit of matchingCommits) {
    let files: string[] = [];
    let stats: CommitStats = { filesChanged: 0, insertions: 0, deletions: 0 };
    if (options.includeGitStats || options.includeChangedFiles) {
      const parsed = parseNumstat(await runGit(
        options.gitPath,
        ["-c", "core.quotePath=false", "show", "--numstat", "--format=", "--no-renames", commit.hash],
        root,
      ));
      files = options.includeChangedFiles ? parsed.files : [];
      stats = options.includeGitStats ? parsed.stats : stats;
    }
    commits.push({ ...commit, files, stats });
  }

  return {
    name: path.basename(root),
    path: root,
    branch: (await runGitOptional(options.gitPath, ["rev-parse", "--abbrev-ref", "HEAD"], root)).trim(),
    remote: (await runGitOptional(options.gitPath, ["config", "--get", "remote.origin.url"], root)).trim(),
    commits,
  };
}

export function reportTotals(repositories: RepositoryData[]): CommitStats & { commits: number } {
  return repositories.reduce(
    (total, repository) => {
      total.commits += repository.commits.length;
      for (const commit of repository.commits) {
        total.filesChanged += commit.stats.filesChanged;
        total.insertions += commit.stats.insertions;
        total.deletions += commit.stats.deletions;
      }
      return total;
    },
    { commits: 0, filesChanged: 0, insertions: 0, deletions: 0 },
  );
}

const THAI_MONTHS = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];

function thaiMonth(month: number, year: number): string {
  return `${THAI_MONTHS[month - 1]} ${year + 543}`;
}

export function thaiWeekLabel(range: DateRange): string {
  const start = new Date(`${range.start}T12:00:00Z`);
  const end = new Date(`${range.end}T12:00:00Z`);
  return `${start.getUTCDate()} ${thaiMonth(start.getUTCMonth() + 1, start.getUTCFullYear())} – `
    + `${end.getUTCDate()} ${thaiMonth(end.getUTCMonth() + 1, end.getUTCFullYear())}`;
}

// ponytail: filenames come in two observed shapes — ISO (`name_2026-09-14_2026-09-18.html`)
// and legacy (`Author_Weekly_Report_29_08-04_09_2026.html`). Handles both, ignores anything else.
export function autoDateSuffix(range: DateRange): string {
  const start = new Date(`${range.start}T12:00:00Z`);
  const end = new Date(`${range.end}T12:00:00Z`);
  return `${start.getUTCDate()}-${start.getUTCMonth() + 1}_${end.getUTCDate()}-${end.getUTCMonth() + 1}_${end.getUTCFullYear()}`;
}

// ponytail: user-facing file base name; empty base falls back to the per-type default.
export function buildOutputFileName(
  base: string,
  range: DateRange,
  autoDate: boolean,
  fallback: string,
): string {
  const name = base.trim() || fallback;
  return autoDate ? `${name}_${autoDateSuffix(range)}` : name;
}

export function parseReportDates(filename: string): { start: Date; end: Date } | undefined {
  const iso = /_(\d{4})-(\d{2})-(\d{2})_(\d{4})-(\d{2})-(\d{2})/.exec(filename);
  if (iso) {
    return {
      start: new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])),
      end: new Date(Number(iso[4]), Number(iso[5]) - 1, Number(iso[6])),
    };
  }
  // Short shape: `<base>_21-9_25-9_2026` (no zero padding) produced by buildOutputFileName.
  const stem = filename.replace(/\.[^.]+$/, "");
  const short = /(\d{1,2})-(\d{1,2})_(\d{1,2})-(\d{1,2})_(\d{4})$/.exec(stem);
  if (short) {
    const year = Number(short[5]);
    return {
      start: new Date(year, Number(short[2]) - 1, Number(short[1])),
      end: new Date(year, Number(short[4]) - 1, Number(short[3])),
    };
  }
  const base = filename.replace(/\.[^.]+$/, "").replace(/^.*_Weekly_Report_/i, "");
  const tokens = base.split("_");
  if (tokens.length === 4) {
    const span = /^(\d{1,2})-(\d{1,2})$/.exec(tokens[1]);
    if (span) {
      const year = Number(tokens[3]);
      return {
        start: new Date(year, Number(tokens[1].split("-")[0]) - 1, Number(tokens[0])),
        end: new Date(year, Number(tokens[2]) - 1, Number(span[2])),
      };
    }
    if (tokens.every((token) => /^\d{1,4}$/.test(token))) {
      const year = Number(tokens[3]);
      const month = Number(tokens[2]) - 1;
      return { start: new Date(year, month, Number(tokens[0])), end: new Date(year, month, Number(tokens[1])) };
    }
  }
  if (tokens.length === 3) {
    const span = /^(\d{1,2})-(\d{1,2})$/.exec(tokens[0]);
    if (span) {
      const year = Number(tokens[2]);
      const startDay = Number(span[1]);
      const endDay = Number(span[2]);
      const month = Number(tokens[1]);
      const wraps = endDay < startDay;
      const startMonth = wraps ? (month === 1 ? 12 : month - 1) : month;
      const startYear = wraps && month === 1 ? year - 1 : year;
      return { start: new Date(startYear, startMonth - 1, startDay), end: new Date(year, month - 1, endDay) };
    }
  }
  return undefined;
}

export function parseReportIndex(content: string): ReportIndexEntry[] {
  const entries = new Map<string, ReportIndexEntry>();
  for (const raw of content.split(/\r?\n/)) {
    const filename = raw.trim();
    if (!filename || filename.includes("://") || /\s/.test(filename) || !/\.(html|md|pdf)$/i.test(filename)) {
      continue;
    }
    const key = filename.toLowerCase();
    if (entries.has(key)) {
      continue;
    }
    const dates = parseReportDates(filename);
    if (!dates) {
      continue;
    }
    const extension = filename.slice(filename.lastIndexOf(".") + 1).toLowerCase();
    const suffix = extension === "html" ? "" : ` (${extension})`;
    entries.set(key, {
      filename,
      label: `${startEndLabel(dates.start, dates.end)}${suffix}`,
      endKey: dates.end.getTime(),
    });
  }
  return [...entries.values()].sort((a, b) => b.endKey - a.endKey);
}

function startEndLabel(start: Date, end: Date): string {
  return `${start.getDate()} ${thaiMonth(start.getMonth() + 1, start.getFullYear())} – `
    + `${end.getDate()} ${thaiMonth(end.getMonth() + 1, end.getFullYear())}`;
}

export function isWeekPickerConfigured(reportBaseUrl: string, reportIndexPath: string): boolean {
  return reportBaseUrl.trim().length > 0 && reportIndexPath.trim().length > 0;
}

function normalizedReportBaseUrl(reportBaseUrl: string): string {
  const trimmed = reportBaseUrl.trim();
  if (!trimmed) {
    return "";
  }
  return trimmed.endsWith("/") ? trimmed : `${trimmed}/`;
}

export function renderWeekPicker(
  currentFilename: string,
  currentLabel: string,
  entries: ReportIndexEntry[],
  reportBaseUrl: string,
): string {
  const baseUrl = normalizedReportBaseUrl(reportBaseUrl);
  if (!baseUrl) {
    return "";
  }
  const others = entries
    .filter((entry) => entry.filename.toLowerCase() !== currentFilename.toLowerCase())
    .map((entry) => `
          <a href="${escapeHtml(baseUrl + entry.filename)}"><span class="week-dot"></span>${escapeHtml(entry.label)}</a>`)
    .join("");
  return `      <div class="week-picker">
        <div class="week-picker-card">
          <button class="week-picker-btn" id="weekPickerBtn" aria-haspopup="true" aria-expanded="false">
            <span>
              <span class="week-picker-label">สัปดาห์ที่แสดง</span><br>
              <span class="week-picker-current">${escapeHtml(currentLabel)}</span>
            </span>
            <span class="week-picker-caret" aria-hidden="true">▾</span>
          </button>
        </div>
        <div class="week-dropdown" id="weekDropdown">
          <a href="${escapeHtml(currentFilename)}" class="active"><span class="week-dot"></span>${escapeHtml(currentLabel)}</a>${others}
        </div>
      </div>
`;
}

export async function readReportIndex(reportIndexPath: string): Promise<ReportIndexEntry[]> {
  if (!reportIndexPath.trim()) {
    return [];
  }
  try {
    return parseReportIndex(await fs.readFile(reportIndexPath, "utf8"));
  } catch {
    return [];
  }
}

// ponytail: append-only, line-deduped, keeps the existing blank-line format.
export async function appendReportIndex(filename: string, reportIndexPath: string): Promise<boolean> {
  if (!reportIndexPath.trim()) {
    return false;
  }
  let content = "";
  try {
    content = await fs.readFile(reportIndexPath, "utf8");
  } catch {
    content = "";
  }
  const known = content.split(/\r?\n/).map((line) => line.trim().toLowerCase());
  if (known.includes(filename.toLowerCase())) {
    return false;
  }
  const separator = content.length === 0 || content.endsWith("\n\n") ? "" : content.endsWith("\n") ? "\n" : "\n\n";
  await fs.writeFile(reportIndexPath, `${content}${separator}${filename}\n`, "utf8");
  return true;
}

// ponytail: functional CSS kept in-code so the picker/task markup works with any style guide.
export const WEEK_PICKER_CSS = `
.week-picker { display: flex; justify-content: flex-end; margin-bottom: 1rem; position: relative; }
.week-picker-card { background: var(--card, #fff); border: 1px solid var(--border, #e2e8f0); border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,0.06); padding: 0.7rem 1rem; min-width: 260px; }
.week-picker-btn { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; width: 100%; background: none; border: none; cursor: pointer; font-family: 'Sarabun', sans-serif; color: var(--primary, #0f172a); text-align: left; }
.week-picker-label { font-weight: 700; font-size: 0.95rem; }
.week-picker-current { color: var(--secondary, #334155); font-size: 0.85rem; }
.week-picker-caret { color: var(--secondary, #334155); transition: transform 0.15s; }
.week-picker-btn[aria-expanded="true"] .week-picker-caret { transform: rotate(180deg); }
.week-dropdown { display: none; position: absolute; right: 0; top: calc(100% + 0.35rem); z-index: 40; background: var(--card, #fff); border: 1px solid var(--border, #e2e8f0); border-radius: 10px; box-shadow: 0 4px 20px rgba(0,0,0,0.15); max-height: 340px; overflow-y: auto; min-width: 300px; padding: 0.35rem; }
.week-dropdown.open { display: block; }
.week-dropdown a { display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.6rem; border-radius: 6px; color: var(--secondary, #334155); text-decoration: none; font-size: 0.9rem; }
.week-dropdown a:hover { background: var(--bg, #f8fafc); color: var(--primary, #0f172a); }
.week-dropdown a.active { background: #eff6ff; color: var(--accent, #3b82f6); font-weight: 600; }
.week-dot { width: 8px; height: 8px; border-radius: 50%; background: #cbd5e1; flex: none; }
.week-dropdown a.active .week-dot { background: var(--success, #10b981); }
.task-group { margin-bottom: 1rem; }
.subtasks { list-style: none; margin-top: 0.35rem; }
.subtasks li { font-size: 0.85rem; color: var(--secondary, #334155); padding-left: 1.1rem; position: relative; margin-top: 0.15rem; }
.subtasks li::before { content: "\\2014"; position: absolute; left: 0; color: #94a3b8; }
.commit-note { font-size: 0.85rem; color: var(--secondary, #334155); display: block; margin-top: 0.15rem; }
.achievement-list li.pending { background: #fffbeb; border-left-color: var(--warning, #f59e0b); }
.achievement-list li.testing { background: #eff6ff; border-left-color: var(--accent, #3b82f6); }
.status-pending { background: #fef3c7; color: #92400e; }
.status-testing { background: #dbeafe; color: #1e40af; }
.status-complete { background: #d1fae5; color: #065f46; }
@media print { .week-picker { display: none; } }
`;

export function formatHeaderDate(range: DateRange, language: ReportLanguage): string {
  const start = new Date(`${range.start}T12:00:00Z`);
  const end = new Date(`${range.end}T12:00:00Z`);
  const pattern = language === "th" ? "th-TH" : "en-US";
  const fmt = (date: Date) =>
    new Intl.DateTimeFormat(pattern, { day: "numeric", month: "short", timeZone: "UTC" }).format(date);
  return language === "th"
    ? `${fmt(start)} — ${fmt(end)} ${end.getUTCFullYear()}`
    : `${fmt(start)} — ${fmt(end)}, ${end.getUTCFullYear()}`;
}

export function renderReport(
  range: DateRange,
  repositories: RepositoryData[],
  language: ReportLanguage,
  generatedAt = new Date(),
  styles?: string,
  options: RenderOptions = {},
): string {
  const totals = reportTotals(repositories);
  const locale = language === "th" ? "th-TH" : "en-US";
  const th = language === "th";
  const labels = th
    ? {
        menu: "เมนูรายงาน",
        overview: "📊 ภาพรวม",
        completedLink: "✅ งานเสร็จแล้ว",
        testingLink: "🟢 งานรอทดสอบ",
        backlogLink: "🟡 งานคงค้าง",
        issuesLink: "🔴 ปัญหา/อุปสรรค",
        focusLink: "🎯 Areas of Focus",
        completedHeading: "✅ งานที่ดำเนินการเสร็จแล้ว",
        testingHeading: "🟢 งานที่รอทดสอบ",
        backlogHeading: "🟡 งานคงค้าง",
        issuesHeading: "🔴 ปัญหา / อุปสรรค",
        focusHeading: "🎯 Areas of Focus",
        headerSubtitle: `Git activity รวม ${repositories.length} projects`,
        commitsLabel: "Commits",
        filesLabel: "ไฟล์ที่เปลี่ยน",
        noCommits: "ไม่มี commits ตรงเงื่อนไข",
        noIssues: "ไม่พบหลักฐานจาก Git ที่ชัดเจนเพียงพอสำหรับระบุปัญหาและแนวทางแก้ไข",
        taskDone: "เสร็จแล้ว",
        taskTesting: "รอทดสอบ",
        taskPending: "กำลังดำเนินการ",
        pendingMark: "(งานคงค้าง)",
        subtaskOf: "subtask ของ",
      }
    : {
        menu: "Report Menu",
        overview: "📊 Overview",
        completedLink: "✅ Completed",
        testingLink: "🟢 Pending Testing",
        backlogLink: "🟡 Backlog",
        issuesLink: "🔴 Issues",
        focusLink: "🎯 Areas of Focus",
        completedHeading: "✅ Completed Work",
        testingHeading: "🟢 Pending Testing",
        backlogHeading: "🟡 Backlog",
        issuesHeading: "🔴 Issues",
        focusHeading: "🎯 Areas of Focus",
        headerSubtitle: `Git activity across ${repositories.length} projects`,
        commitsLabel: "Commits",
        filesLabel: "Changed files",
        noCommits: "No matching commits",
        noIssues: "Git evidence does not clearly identify an issue and solution.",
        taskDone: "Complete",
        taskTesting: "Testing",
        taskPending: "In progress",
        pendingMark: "(backlog)",
        subtaskOf: "subtask of",
      };
  const headerDate = formatHeaderDate(range, language);

  const focusRows = repositories.map((repository) => {
    const counts = new Map<string, number>();
    for (const commit of repository.commits) {
      for (const file of commit.files) {
        const area = file.split(/[\\/]/)[0] || "Repository";
        counts.set(area, (counts.get(area) ?? 0) + 1);
      }
    }
    const topFocus = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    const area = topFocus?.[0] ?? "-";
    const changedPaths = topFocus?.[1] ?? 0;
    const details = th
      ? `${repository.commits.length} commits · ${changedPaths} เส้นทางไฟล์ในส่วนหลัก`
      : `${repository.commits.length} commits · ${changedPaths} paths in the main area`;
    return `
              <tr>
                <td>${escapeHtml(repository.name)}</td>
                <td>${escapeHtml(area)}</td>
                <td>${repository.commits.length}</td>
                <td>${escapeHtml(details)}</td>
              </tr>`;
  }).join("");

  const tasks = options.tasks ?? [];
  const repoByName = new Map(repositories.map((repository) => [repository.name, repository]));
  const commitByHash = new Map<string, { commit: CommitData; repository: RepositoryData }>();
  for (const repository of repositories) {
    for (const commit of repository.commits) {
      commitByHash.set(commit.hash, { commit, repository });
    }
  }
  const taskByHash = new Set(tasks.flatMap((task) => task.hashes));

  const badgeFor = (status: TaskStatus): { className: string; text: string } => {
    if (status === "testing") {
      return { className: "status-testing", text: labels.taskTesting };
    }
    if (status === "pending") {
      return { className: "status-pending", text: labels.taskPending };
    }
    return { className: "status-complete", text: labels.taskDone };
  };

  const commitItem = (commit: CommitData, repository: RepositoryData, withRepo: boolean): string => `
            <li>
              <span class="commit-subject">${escapeHtml(commit.subject)}</span>
              <span class="commit-meta">${withRepo ? `${escapeHtml(repository.name)} · ` : ""}${escapeHtml(commit.date.slice(0, 10))} · ${escapeHtml(commit.hash.slice(0, 7))} · ${escapeHtml(commit.author)} · ${commit.stats.filesChanged} ${escapeHtml(labels.filesLabel)} (+${commit.stats.insertions}/-${commit.stats.deletions})</span>${commit.files.length > 0
              ? `
              <span class="commit-files">${escapeHtml(commit.files.join(", "))}</span>`
              : ""}
            </li>`;

  const groupKey = (task: TaskMapping): string =>
    task.group?.trim() || task.repos.join(" + ") || "Tasks";

  const groupHeading = (key: string, repoNames: string[]): string => {
    const repos = repoNames.join(" + ");
    return key === repos || !repos ? key : `${key} — ${repos}`;
  };

  const taskGroupHtml = (task: TaskMapping): string => {
    const badge = badgeFor(task.status);
    return `
          <div class="task-group">
            <ul class="achievement-list">
              <li>
                <span class="task-content">
                  <span class="task-title">${escapeHtml(task.title)}</span>${task.subtasks.length > 0
        ? `
                  <ul class="subtasks">${task.subtasks.map((subtask) => `
                    <li>${escapeHtml(subtask.text)}${subtask.pending ? ` ${escapeHtml(labels.pendingMark)}` : ""}</li>`).join("")}
                  </ul>`
        : ""}
                </span>
                <span class="status-badge ${badge.className}">${escapeHtml(badge.text)}</span>
              </li>
            </ul>
          </div>`;
  };

  const sectionMeta = (tasksInGroup: TaskMapping[]): { repoNames: string[]; meta: string } => {
    const repoNames: string[] = [];
    const remotes: string[] = [];
    for (const task of tasksInGroup) {
      for (const name of task.repos) {
        if (!repoNames.includes(name)) {
          repoNames.push(name);
        }
        const remote = repoByName.get(name)?.remote;
        if (remote && !remotes.includes(remote)) {
          remotes.push(remote);
        }
      }
    }
    return { repoNames, meta: [...repoNames, ...remotes].join(" · ") };
  };

  const navItems: Array<{ id: string; name: string }> = [];
  const completedBlocks: string[] = [];
  let sectionIndex = 0;

  const mappedCommits = (tasksInGroup: TaskMapping[]): Array<{ commit: CommitData; repository: RepositoryData }> => {
    const commits: Array<{ commit: CommitData; repository: RepositoryData }> = [];
    for (const task of tasksInGroup) {
      for (const hash of task.hashes) {
        const found = commitByHash.get(hash);
        if (found) {
          commits.push(found);
        }
      }
    }
    return commits;
  };

  const completeGroups = new Map<string, TaskMapping[]>();
  for (const task of tasks.filter((item) => item.status === "complete")) {
    const key = groupKey(task);
    completeGroups.set(key, [...(completeGroups.get(key) ?? []), task]);
  }
  for (const [key, groupTasks] of completeGroups) {
    const id = `repo-${sectionIndex}`;
    sectionIndex += 1;
    const { repoNames, meta } = sectionMeta(groupTasks);
    const commits = mappedCommits(groupTasks);
    navItems.push({ id, name: key });
    completedBlocks.push(`
        <div class="project-section" id="${id}">
          <h3>${escapeHtml(groupHeading(key, repoNames))} (${commits.length} ${escapeHtml(labels.commitsLabel)})</h3>${meta ? `
          <p class="repo-meta">${escapeHtml(meta)}</p>` : ""}${groupTasks.map(taskGroupHtml).join("")}${commits.length > 0
        ? `
          <ul class="commit-list">${commits.map(({ commit, repository }) => commitItem(commit, repository, true)).join("")}
          </ul>`
        : ""}
        </div>`);
  }
  for (const repository of repositories) {
    const commits = repository.commits.filter((commit) => !taskByHash.has(commit.hash));
    if (commits.length === 0) {
      continue;
    }
    const id = `repo-${sectionIndex}`;
    sectionIndex += 1;
    const repoMeta = [repository.branch, repository.remote].filter((part) => part).join(" · ");
    navItems.push({ id, name: repository.name });
    completedBlocks.push(`
        <div class="project-section" id="${id}">
          <h3>${escapeHtml(repository.name)} (${commits.length} ${escapeHtml(labels.commitsLabel)})</h3>${repoMeta ? `
          <p class="repo-meta">${escapeHtml(repoMeta)}</p>` : ""}
          <ul class="commit-list">${commits.map((commit) => commitItem(commit, repository, false)).join("")}
          </ul>
        </div>`);
  }
  const repoNav = navItems
    .map((item) => `
        <a href="#${item.id}">${escapeHtml(item.name)}</a>`)
    .join("");
  const repoSections = completedBlocks.join("") || `
        <p class="empty-hint">-</p>`;

  const testingBlocks = tasks
    .filter((task) => task.status === "testing")
    .map((task) => {
      const { repoNames, meta } = sectionMeta([task]);
      const commits = mappedCommits([task]);
      return `
        <div class="project-section">
          <h3>${escapeHtml(groupHeading(groupKey(task), repoNames))}</h3>${meta ? `
          <p class="repo-meta">${escapeHtml(meta)}</p>` : ""}${taskGroupHtml(task)}${commits.length > 0
        ? `
          <ul class="commit-list">${commits.map(({ commit, repository }) => commitItem(commit, repository, true)).join("")}
          </ul>`
        : ""}
        </div>`;
    })
    .join("");
  const testingSection = testingBlocks || `
        <p class="empty-hint">-</p>`;

  const backlogLi = (title: string, meta: string): string => `
            <li class="pending">
              <span class="task-content">
                <span class="task-title">${escapeHtml(title)}</span>${meta ? `
                <span class="task-meta">${escapeHtml(meta)}</span>` : ""}
              </span>
              <span class="status-badge status-pending">${escapeHtml(labels.taskPending)}</span>
            </li>`;
  const backlogGroups = new Map<string, string[]>();
  for (const task of tasks) {
    const key = groupKey(task);
    const items = backlogGroups.get(key) ?? [];
    if (task.status === "pending") {
      items.push(backlogLi(task.title, task.repos.join(" + ")));
    }
    for (const subtask of task.subtasks.filter((item) => item.pending)) {
      items.push(backlogLi(subtask.text, `${labels.subtaskOf} "${task.title}"`));
    }
    if (items.length > 0) {
      backlogGroups.set(key, items);
    }
  }
  const backlogSection = backlogGroups.size === 0
    ? `
        <p class="empty-hint">-</p>`
    : [...backlogGroups.entries()].map(([key, items]) => `
        <div class="project-section">
          <h3>${escapeHtml(key)}</h3>
          <ul class="achievement-list">${items.join("")}
          </ul>
        </div>`).join("");
  // ponytail: functional CSS is always embedded so the picker/tasks render with any guide.
  const styleBlock = [styles, options.weekPickerHtml || tasks.length > 0 ? WEEK_PICKER_CSS : ""]
    .filter((part) => part)
    .join("\n");

  return `<!DOCTYPE html>
<html lang="${language}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Weekly Report | ${headerDate}</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
  ${styleBlock ? `<style>\n${styleBlock}\n</style>` : ""}
</head>
<body>
  <div class="report-layout">
    <button class="mobile-nav-toggle" onclick="document.querySelector('.report-sidebar').classList.toggle('open')">☰</button>

    <aside class="report-sidebar">
      <div class="sidebar-title">${labels.menu}</div>
      <nav class="sidebar-nav">
        <a href="#overview">${labels.overview}</a>
        <a href="#completed">${labels.completedLink}</a>
        <a href="#testing">${labels.testingLink}</a>
        <a href="#backlog">${labels.backlogLink}</a>
        <a href="#issues">${labels.issuesLink}</a>${repoNav}
        <a href="#focus">${labels.focusLink}</a>
        <a href="#next-plan">🧭 Next Plan</a>
      </nav>
    </aside>

    <main class="container" data-active-projects="${repositories.length}">
${options.weekPickerHtml ?? ""}      <header class="report-header" id="overview">
        <p class="eyebrow">WEEKLY REPORT</p>
        <h1>${headerDate}</h1>
        <p>${labels.headerSubtitle}</p>
      </header>

      <div class="summary-grid">
        <div class="stat-card green"><span class="number">${totals.commits}</span><span class="label">Total Commits</span></div>
        <div class="stat-card blue"><span class="number">${repositories.length}</span><span class="label">Active Projects</span></div>
        <div class="stat-card amber"><span class="number">${totals.filesChanged}</span><span class="label">Files Changed</span></div>
      </div>
      <section id="completed">
        <h2>${labels.completedHeading}</h2>${repoSections}
      </section>

      <section id="testing">
        <h2>${labels.testingHeading}</h2>${testingSection}
      </section>

      <section id="backlog">
        <h2>${labels.backlogHeading}</h2>${backlogSection}
      </section>

      <section id="issues">
        <h2>${labels.issuesHeading}</h2>
        <div class="issue-item no-issue"><p class="solution-text">${escapeHtml(labels.noIssues)}</p></div>
      </section>

      <section id="focus">
        <h2>${labels.focusHeading}</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Project</th><th>Area</th><th>Commits</th><th>Details</th></tr></thead>
            <tbody>${focusRows}
            </tbody>
          </table>
        </div>
      </section>

      <div class="next-plan" id="next-plan">
        <h2>🧭 Next Plan</h2>
        <p class="empty-hint">-</p>
      </div>

      <footer>
        Generated on ${escapeHtml(generatedAt.toLocaleString(locale))} · ${repositories.length} Active Projects · ${totals.commits} Commits
      </footer>
    </main>
  </div>

  <script>
    (function () {
      var links = document.querySelectorAll('.sidebar-nav a');
      var ids = Array.from(links).map(function (a) { return a.getAttribute('href').slice(1); });
      var cur = null;
      function set(id) {
        links.forEach(function (l) { l.classList.toggle('active', l.getAttribute('href') === '#' + id); });
        cur = id;
      }
      function onScroll() {
        var pos = window.scrollY + 120;
        for (var i = ids.length - 1; i >= 0; i--) {
          var el = document.getElementById(ids[i]);
          if (el && el.offsetTop <= pos) { if (cur !== ids[i]) set(ids[i]); break; }
        }
      }
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
      links.forEach(function (l) {
        l.addEventListener('click', function () {
          if (window.innerWidth <= 900) document.querySelector('.report-sidebar').classList.remove('open');
        });
      });
    })();

    (function () {
      var btn = document.getElementById('weekPickerBtn');
      var dd = document.getElementById('weekDropdown');
      if (!btn || !dd) return;
      function close() {
        dd.classList.remove('open');
        btn.setAttribute('aria-expanded', 'false');
      }
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = dd.classList.toggle('open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      document.addEventListener('click', function (e) {
        if (!dd.contains(e.target)) close();
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') close();
      });
    })();
  </script>
</body>
</html>
`;
}


export function buildGitLogSummary(
  range: DateRange,
  repositories: RepositoryData[],
  language: ReportLanguage,
): string {
  const lines = [
    `# Weekly Git Summary - ${range.start}..${range.end}`,
    "",
  ];
  if (language === "en") {
    lines.push("Fact-based summary grouped by project from collected Git metadata.", "");
  }
  for (const repository of repositories) {
    lines.push(`## ${repository.name}`, "");
    if (repository.commits.length === 0) {
      lines.push("- No matching commits", "");
      continue;
    }
    for (const commit of repository.commits) {
      lines.push(`- ${commit.subject}`, "");
    }
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

// ponytail: raw data export for spreadsheets/automation; JSON mirrors memory shape, CSV is one row per commit.
export function buildReportJson(range: DateRange, repositories: RepositoryData[]): string {
  return `${JSON.stringify(
    {
      tool: "weekly-report-vscode",
      period: { start: range.start, end: range.end },
      repositories: repositories.map((repository) => ({
        name: repository.name,
        path: repository.path,
        branch: repository.branch,
        remote: repository.remote,
        commits: repository.commits.map((commit) => ({
          hash: commit.hash,
          date: commit.date,
          author: commit.author,
          email: commit.email,
          subject: commit.subject,
          filesChanged: commit.stats.filesChanged,
          insertions: commit.stats.insertions,
          deletions: commit.stats.deletions,
          files: commit.files,
        })),
      })),
    },
    null,
    2,
  )}\n`;
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function buildReportCsv(range: DateRange, repositories: RepositoryData[]): string {
  // BOM so Excel reads UTF-8 (Thai subjects/authors) correctly.
  const rows = [
    "\uFEFFperiod_start,period_end,repository,path,branch,hash,date,author,email,subject,filesChanged,insertions,deletions,files",
  ];
  for (const repository of repositories) {
    for (const commit of repository.commits) {
      rows.push(
        [
          range.start,
          range.end,
          repository.name,
          repository.path,
          repository.branch,
          commit.hash,
          commit.date,
          commit.author,
          commit.email,
          commit.subject,
          commit.stats.filesChanged,
          commit.stats.insertions,
          commit.stats.deletions,
          commit.files.join(";"),
        ].map(csvCell).join(","),
      );
    }
  }
  return `${rows.join("\r\n")}\r\n`;
}

export function validateReportHtml(html: string, activeProjects: number, requireWeekPicker = false): string[] {
  const errors: string[] = [];
  if (!/^<!DOCTYPE html>/i.test(html.trim())) {
    errors.push("Missing HTML doctype.");
  }
  if (!html.includes(`data-active-projects="${activeProjects}"`)) {
    errors.push("Active project count does not match.");
  }
  if (!/<\/html>\s*$/i.test(html)) {
    errors.push("HTML document is incomplete.");
  }
  if (requireWeekPicker && !html.includes('class="week-picker"')) {
    errors.push("Missing week picker dropdown.");
  }
  if (/all tasks completed/i.test(html)) {
    errors.push("Unsupported completion claim found.");
  }
  return errors;
}

export type StyleMode = "guide" | "none" | "off";

export const FREE_STYLE_HINT =
  "No report guide was provided and styling is left entirely to you. Design an attractive, readable style of your own choice (colors, layout, typography) and apply it consistently. The output HTML must contain a complete embedded <style> block you design; do not reference external stylesheets.";

export const MINIMAL_WARM_HINT =
  "No report guide was selected. Use a minimal style with soft warm tones that is easy to read — no garish colors. Use a clean sans-serif typeface with generous white space. The output HTML must contain a complete embedded <style> block; do not reference external stylesheets.";

export function buildKiloPrompt(
  range: DateRange,
  repositories: RepositoryData[],
  language: ReportLanguage,
  reportPath: string,
  styleGuide?: string,
  styleMode: StyleMode = "guide",
  extraPrompt?: string,
  tasks?: TaskMapping[],
): string {
  return `# Weekly Report Task

Update the existing report at:

${reportPath}

Write the report summaries in ${language === "th" ? "Thai" : "English"}.

Rules:

1. Use only information supported by the Git data below.
2. Do not invent completed work, problems, solutions, or status.
3. Structure and style the report to match the report guide below; you may add, remove, reorder, or rename sections and tables to match it.
4. Do not expose raw commit messages when a clearer factual summary is possible.
5. Include Issues & Solutions only when Git evidence supports both.
6. Do not generate or infer Next Plan unless the report guide asks for it.
7. Produce only the single HTML report at the path above.
8. Do not read source files, diffs, .env files, credentials, secrets, or binaries.
9. Additional user instructions (if present below) take precedence over structure preservation: follow requested sections, regrouping, or removals.
10. Preserve the week-picker dropdown (class "week-picker") exactly; it must keep every week link from the report index.
11. Preserve every task the user provided — title, status, completion date, owner, tester — and every backlog item. Never invent or remove tasks; only their presentation may follow the guide.
12. Keep <main class="container" data-active-projects="N"> with N unchanged.

${styleGuide
  ? `Report Guide:

${styleGuide}

`
  : `${styleMode === "off" ? FREE_STYLE_HINT : MINIMAL_WARM_HINT}

`}${extraPrompt ? `Additional user instructions:\n\n${extraPrompt}\n\n` : ""}Report period: ${range.start} through ${range.end}, inclusive.

${tasks && tasks.length > 0 ? `Task mapping provided by the user (the only source for task names and status):

\`\`\`json
${JSON.stringify(tasks, null, 2)}
\`\`\`

` : ""}Git context:

\`\`\`json
${JSON.stringify({ range, repositories }, null, 2)}
\`\`\`
`;
}

export interface ConfigSource {
  get<T>(key: string, defaultValue: T): T;
  inspect<T>(key: string):
    | { globalValue?: T; workspaceValue?: T; workspaceFolderValue?: T }
    | undefined;
}

export function migratedSetting<T>(
  config: ConfigSource,
  newKey: string,
  oldKey: string,
  defaultValue: T,
): T {
  const seen = config.inspect<T>(newKey);
  if (
    seen !== undefined
    && (seen.globalValue !== undefined
      || seen.workspaceValue !== undefined
      || seen.workspaceFolderValue !== undefined)
  ) {
    return config.get<T>(newKey, defaultValue);
  }
  const legacy = config.get<T | undefined>(oldKey, undefined);
  return legacy ?? config.get<T>(newKey, defaultValue);
}

export const MAX_GUIDE_CSS_BYTES = 200 * 1024;

export function extractHtmlDocument(text: string): string {
  const lower = text.toLowerCase();
  const doctypeAt = lower.indexOf("<!doctype html>");
  const htmlAt = lower.indexOf("<html");
  let start = -1;
  if (doctypeAt !== -1 && (htmlAt === -1 || doctypeAt < htmlAt)) {
    start = doctypeAt;
  } else if (htmlAt !== -1) {
    start = htmlAt;
  } else {
    return text;
  }
  const end = lower.lastIndexOf("</html>");
  if (end === -1 || end < start) {
    return "";
  }
  return text.slice(start, end + "</html>".length);
}

export function extractChatContent(data: unknown): string | undefined {
  const content = (data as { choices?: Array<{ message?: { content?: unknown } }> })
    ?.choices?.[0]?.message?.content;
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    const text = content
      .filter((part): part is { text: string } =>
        typeof part === "object" && part !== null
        && "text" in part && typeof (part as { text: unknown }).text === "string")
      .map((part) => part.text)
      .join("");
    return text || undefined;
  }
  return undefined;
}

export function extractCssFromGuide(markdown: string): string {
  const blocks: string[] = [];
  for (const match of markdown.matchAll(/```css[ \t]*\r?\n([\s\S]*?)```/g)) {
    const css = match[1].trim();
    if (css) {
      blocks.push(css);
    }
  }
  return blocks.join("\n");
}

export function buildPrintToPdfArgs(pdfPath: string, htmlPath: string): string[] {
  return [
    "--headless",
    "--disable-gpu",
    "--no-sandbox",
    "--hide-scrollbars",
    "--no-pdf-header-footer",
    "--virtual-time-budget=5000",
    `--print-to-pdf=${pdfPath}`,
    htmlPath,
  ];
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function runGit(gitPath: string, args: string[], cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      gitPath,
      args,
      { cwd, encoding: "utf8", maxBuffer: 20 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(stderr.trim() || error.message));
          return;
        }
        resolve(stdout);
      },
    );
  });
}

async function runGitOptional(gitPath: string, args: string[], cwd?: string): Promise<string> {
  try {
    return await runGit(gitPath, args, cwd);
  } catch {
    return "";
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
