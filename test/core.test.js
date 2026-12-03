const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  calculateDateRange,
  autoDateSuffix,
  buildGitLogSummary,
  buildKiloPrompt,
  buildOutputFileName,
  buildReportCsv,
  buildReportJson,
  extractChatContent,
  extractHtmlDocument,
  buildPrintToPdfArgs,
  appendReportIndex,
  extractCssFromGuide,
  isWeekPickerConfigured,
  migratedSetting,
  readReportIndex,
  mergeRepositoryPaths,
  nextScheduleDelay,
  parseGitLog,
  parseNumstat,
  parseReportDates,
  parseReportIndex,
  renderReport,
  renderWeekPicker,
  resolveDateRange,
  thaiWeekLabel,
  validateStyleGuideFile,
  validateReportHtml,
} = require("../out/core.js");
const { fill, resolveUILanguage, t, uiKeys } = require("../out/i18n.js");

test("uses an inclusive local 7-day period", () => {
  assert.deepEqual(
    calculateDateRange(7, new Date(2026, 7, 14, 18, 30)),
    { start: "2026-08-08", end: "2026-08-14" },
  );
});

test("uses custom dates when valid and falls back to rolling otherwise", () => {
  const now = new Date(2026, 7, 14, 18, 30);
  assert.deepEqual(resolveDateRange(7, "2026-08-01", "2026-08-10", now), { start: "2026-08-01", end: "2026-08-10" });
  assert.deepEqual(resolveDateRange(7, "10/08/2026", "2026-08-10", now), { start: "2026-08-08", end: "2026-08-14" });
  assert.deepEqual(resolveDateRange(7, "", "2026-08-10", now), { start: "2026-08-08", end: "2026-08-14" });
});

test("builds a single Markdown git log summary grouped by project", () => {
  const repositories = [
    { name: "alfa-backend", path: "x", branch: "main", remote: "", commits: [{ hash: "a", date: "2026-08-10", author: "Dev", email: "d@e.com", subject: "feat: report", files: [], stats: { filesChanged: 0, insertions: 0, deletions: 0 } }] },
    { name: "api", path: "y", branch: "main", remote: "", commits: [] },
  ];
  const summary = buildGitLogSummary({ start: "2026-08-08", end: "2026-08-14" }, repositories, "th");
  assert.ok(summary.includes("## alfa-backend"));
  assert.ok(summary.includes("- feat: report"));
  assert.ok(summary.includes("## api"));
});

test("keeps repository basket entries while removing duplicate paths", () => {
  const alfa = path.resolve("C:/work/Alfa/alfa-backend");
  const centralize = path.resolve("C:/work/Centralize/aus-management-api");
  assert.deepEqual(mergeRepositoryPaths([alfa], [alfa, centralize]), [alfa, centralize].sort());
});

test("accepts Markdown Report Guides up to 2 MB", () => {
  assert.deepEqual(validateStyleGuideFile("style-guide.MD", 2 * 1024 * 1024), []);
  assert.deepEqual(validateStyleGuideFile("style-guide.css", 10), ["Report Guide must be a .md file."]);
  assert.deepEqual(validateStyleGuideFile("style-guide.md", 2 * 1024 * 1024 + 1), [
    "Report Guide must not exceed 2 MB.",
  ]);
});

test("parses commit metadata and numeric stats", () => {
  const commits = parseGitLog(
    "abc123\x1f2026-08-14T10:00:00+07:00\x1fDev\x1fdev@example.com\x1ffeat: report\x00\n",
  );
  assert.equal(commits.length, 1);
  assert.equal(commits[0].subject, "feat: report");

  assert.deepEqual(parseNumstat("12\t3\tsrc/report.ts\n-\t-\tassets/logo.png\n"), {
    files: ["src/report.ts", "assets/logo.png"],
    stats: { filesChanged: 2, insertions: 12, deletions: 3 },
  });
});

test("builds headless print-to-pdf args ending with the HTML path", () => {
  const args = buildPrintToPdfArgs("C:/out/report.pdf", "C:/out/report.html");
  assert.ok(args.includes("--headless"));
  assert.ok(args.includes("--no-pdf-header-footer"));
  assert.ok(args.some((arg) => arg.startsWith("--print-to-pdf=C:/out/report.pdf")));
  assert.equal(args[args.length - 1], "C:/out/report.html");
});

test("buildKiloPrompt uses a distinct style hint per mode", () => {
  const range = { start: "2026-08-01", end: "2026-08-14" };
  const off = buildKiloPrompt(range, [], "th", "r.html", undefined, "off");
  const none = buildKiloPrompt(range, [], "th", "r.html", undefined, "none");
  const guide = buildKiloPrompt(range, [], "th", "r.html", "## Guide", "guide");
  assert.match(off, /left entirely to you/);
  assert.match(none, /soft warm tones/);
  assert.match(guide, /## Guide/);
  assert.doesNotMatch(guide, /soft warm tones|left entirely to you/);
  const extra = buildKiloPrompt(range, [], "th", "r.html", undefined, "none", "drop empty sections");
  assert.match(extra, /Additional user instructions:\n\ndrop empty sections/);
  const plain = buildKiloPrompt(range, [], "th", "r.html", undefined, "none");
  assert.doesNotMatch(plain, /Additional user instructions:\n\n/);
});

test("extracts the html document from fenced or padded model output", () => {
  assert.equal(extractHtmlDocument("```html\n<!DOCTYPE html><p>x</p></html>\n```"), "<!DOCTYPE html><p>x</p></html>");
  assert.equal(extractHtmlDocument("Sure!\n<HTML><p>x</p></HTML> done"), "<HTML><p>x</p></HTML>");
  assert.equal(extractHtmlDocument("no html here"), "no html here");
  assert.equal(extractHtmlDocument("<!DOCTYPE html><p>truncated"), "");
});

test("extracts chat content from string and parts shapes", () => {
  assert.equal(extractChatContent({ choices: [{ message: { content: "hi" } }] }), "hi");
  assert.equal(extractChatContent({ choices: [{ message: { content: [{ text: "a" }, { text: "b" }] } }] }), "ab");
  assert.equal(extractChatContent({ choices: [] }), undefined);
  assert.equal(extractChatContent({}), undefined);
});

test("extracts css fences from a guide and ignores other fences", () => {
  assert.equal(extractCssFromGuide("no fences here"), "");
  assert.equal(extractCssFromGuide("```css\n\n```"), "");
  assert.equal(
    extractCssFromGuide("# Guide\n```css\na{color:red}\n```\ntext\n```\nb{color:blue}\n```\n```css\nc{color:green}\n```"),
    "a{color:red}\nc{color:green}",
  );
});

test("prefers new setting keys but falls back to legacy keys", () => {
  const fresh = { get: (key, def) => def, inspect: () => undefined };
  assert.equal(migratedSetting(fresh, "a.b", "a", "dflt"), "dflt");
  const explicit = {
    get: (key, def) => (key === "a.b" ? "new" : def),
    inspect: (key) => (key === "a.b" ? { globalValue: "new" } : undefined),
  };
  assert.equal(migratedSetting(explicit, "a.b", "a", "dflt"), "new");
  const legacy = {
    get: (key, def) => (key === "a" ? "old" : def),
    inspect: () => undefined,
  };
  assert.equal(migratedSetting(legacy, "a.b", "a", "dflt"), "old");
});

test("renders an Areas of Focus section linked from the sidebar", () => {
  const html = renderReport(
    { start: "2026-08-01", end: "2026-08-14" },
    [{
      name: "demo",
      path: "C:/work/demo",
      branch: "main",
      remote: "",
      commits: [{
        hash: "abc123456",
        date: "2026-08-14T10:00:00+07:00",
        author: "Dev",
        email: "dev@example.com",
        subject: "feat: x",
        files: ["src/a.ts", "src/b.ts"],
        stats: { filesChanged: 2, insertions: 1, deletions: 0 },
      }],
    }],
    "th",
    new Date("2026-08-14T12:00:00Z"),
  );
  assert.match(html, /<a href="#focus">/);
  assert.match(html, /<section id="focus">[\s\S]*?<td>demo<\/td>[\s\S]*?<td>src<\/td>/);
});

test("embeds provided styles and omits the style tag otherwise", () => {
  const range = { start: "2026-08-01", end: "2026-08-14" };
  const at = new Date("2026-08-14T12:00:00Z");
  const styled = renderReport(range, [], "th", at, "body{color:red}");
  assert.match(styled, /<style>\nbody\{color:red\}\n<\/style>/);
  const bare = renderReport(range, [], "th", at);
  assert.doesNotMatch(bare, /<style>/);
});

test("renders data-driven HTML with fixed ordered sections", () => {
  const repositories = [{
    name: "demo<script>",
    path: "C:/work/demo",
    branch: "main",
    remote: "",
    commits: [{
      hash: "abc123456",
      date: "2026-08-14T10:00:00+07:00",
      author: "Dev",
      email: "dev@example.com",
      subject: "feat: safer <report>",
      files: ["src/report.ts"],
      stats: { filesChanged: 1, insertions: 12, deletions: 3 },
    }],
  }];
  const html = renderReport(
    { start: "2026-08-01", end: "2026-08-14" },
    repositories,
    "th",
    new Date("2026-08-14T12:00:00Z"),
  );

  assert.deepEqual(validateReportHtml(html, 1), []);
  assert.match(html, /demo&lt;script&gt;/);
  assert.match(html, /safer &lt;report&gt;/);
  assert.match(html, /<aside class="report-sidebar">/);
  assert.match(html, /<section id="completed">[\s\S]*?<div class="project-section" id="repo-0">/);
  assert.match(html, /<a href="#completed">/);
  assert.match(html, /<section id="testing">[\s\S]*?<p class="empty-hint">-<\/p>/);
  assert.match(html, /<section id="backlog">[\s\S]*?<p class="empty-hint">-<\/p>/);
  assert.match(html, /<section id="issues">[\s\S]*?class="solution-text"/);
  assert.match(html, /<a href="#next-plan">/);
  assert.match(html, /<div class="next-plan" id="next-plan">[\s\S]*?<p class="empty-hint">-<\/p>/);
  assert.match(html, /<span class="commit-subject">feat: safer &lt;report&gt;<\/span>/);
  assert.match(html, /Dev/);
  assert.match(html, /src\/report\.ts/);
  assert.match(html, /<div class="stat-card green"><span class="number">1<\/span>/);
});

test("parses legacy and ISO report filenames into Thai week labels", () => {
  // local date parts so a non-UTC test machine cannot shift the day.
  const day = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

  const wrapped = parseReportDates("User_Weekly_Report_23-3_7_2026.html");
  assert.equal(day(wrapped.start), "2026-06-23");
  assert.equal(day(wrapped.end), "2026-07-03");

  const splitMonths = parseReportDates("User_Weekly_Report_29_08-04_09_2026.html");
  assert.equal(day(splitMonths.start), "2026-08-29");
  assert.equal(day(splitMonths.end), "2026-09-04");

  const simple = parseReportDates("User_Weekly_Report_17-21_08_2026.html");
  assert.equal(day(simple.start), "2026-08-17");
  assert.equal(day(simple.end), "2026-08-21");

  const iso = parseReportDates("weekly-report-prompt_2026-09-14_2026-09-18.html");
  assert.equal(day(iso.start), "2026-09-14");
  assert.equal(day(iso.end), "2026-09-18");
  assert.equal(parseReportDates("not-a-report.txt"), undefined);
});

test("builds output file names with an optional numeric auto date", () => {
  const range = { start: "2026-09-21", end: "2026-09-25" };
  assert.equal(autoDateSuffix(range), "21-9_25-9_2026");
  assert.equal(buildOutputFileName("weekly_report", range, true, "x"), "weekly_report_21-9_25-9_2026");
  assert.equal(buildOutputFileName("report", range, true, "x"), "report_21-9_25-9_2026");
  assert.equal(buildOutputFileName("report", range, false, "x"), "report");
  assert.equal(buildOutputFileName("", range, true, "weekly_report"), "weekly_report_21-9_25-9_2026");
  assert.equal(buildOutputFileName("", range, false, "weekly_summary"), "weekly_summary");
});

test("parses the short auto-date filename back into a week label", () => {
  const entries = parseReportIndex("weekly_report_21-9_25-9_2026.html");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].label, "21 กันยายน 2569 – 25 กันยายน 2569");
  assert.equal(entries[0].filename, "weekly_report_21-9_25-9_2026.html");
});

test("builds the index newest-first and ignores links", () => {
  const entries = parseReportIndex([
    "link ที่ไห้ดึง",
    "https://example.com/weekly-report/User_Weekly_Report_17-21_08_2026.html",
    "",
    "User_Weekly_Report_07-11_09_2026.html",
    "",
    "User_Weekly_Report_23-3_7_2026.html",
    "",
    "User_Weekly_Report_16-20_3_2026.pdf",
  ].join("\n"));
  assert.equal(entries.length, 3);
  assert.equal(entries[0].filename, "User_Weekly_Report_07-11_09_2026.html");
  assert.equal(entries[0].label, "7 กันยายน 2569 – 11 กันยายน 2569");
  assert.equal(entries[1].label, "23 มิถุนายน 2569 – 3 กรกฎาคม 2569");
  assert.equal(entries[2].label, "16 มีนาคม 2569 – 20 มีนาคม 2569 (pdf)");
});

test("renders the week picker with an active current week and published links", () => {
  const baseUrl = "https://example.com/weekly-report/";
  const html = renderWeekPicker(
    "weekly-report_2026-09-14_2026-09-18.html",
    thaiWeekLabel({ start: "2026-09-14", end: "2026-09-18" }),
    parseReportIndex("User_Weekly_Report_07-11_09_2026.html"),
    baseUrl,
  );
  assert.match(html, /class="week-picker"/);
  assert.match(html, /href="weekly-report_2026-09-14_2026-09-18\.html" class="active"/);
  assert.match(html, /14 กันยายน 2569 – 18 กันยายน 2569/);
  assert.match(html, /https:\/\/example\.com\/weekly-report\/User_Weekly_Report_07-11_09_2026\.html/);
});

test("skips week picker and index IO when settings are empty", async () => {
  assert.equal(isWeekPickerConfigured("", ""), false);
  assert.equal(isWeekPickerConfigured("https://example.com/weekly-report/", ""), false);
  assert.equal(renderWeekPicker("a.html", "label", parseReportIndex("b.html"), ""), "");
  assert.deepEqual(await readReportIndex(""), []);
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "wr-index-"));
  const indexPath = path.join(tempRoot, "report-date.md");
  await fs.writeFile(indexPath, "User_Weekly_Report_07-11_09_2026.html\n", "utf8");
  assert.equal(await appendReportIndex("new.html", ""), false);
  const before = await fs.readFile(indexPath, "utf8");
  await appendReportIndex("new.html", indexPath);
  const after = await fs.readFile(indexPath, "utf8");
  assert.match(after, /new\.html/);
  assert.notEqual(before, after);
});

test("reads and dedupes the configured index path", async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "wr-read-"));
  const indexPath = path.join(tempRoot, "report-date.md");
  await fs.writeFile(indexPath, "User_Weekly_Report_07-11_09_2026.html\n\n", "utf8");
  const entries = await readReportIndex(indexPath);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].filename, "User_Weekly_Report_07-11_09_2026.html");
  assert.equal(await appendReportIndex("User_Weekly_Report_07-11_09_2026.html", indexPath), false);
});

test("groups commits under user-provided tasks and fills the backlog", () => {
  const repositories = [{
    name: "alfa",
    path: "C:/work/alfa",
    branch: "main",
    remote: "",
    commits: [{
      hash: "h1",
      date: "2026-09-15T10:00:00+07:00",
      author: "Dev",
      email: "d@e.com",
      subject: "feat: mapped",
      files: ["src/a.ts"],
      stats: { filesChanged: 1, insertions: 2, deletions: 0 },
    }],
  }];
  const tasks = [
    {
      title: "Task A",
      status: "complete",
      group: "Alfa",
      repos: ["alfa"],
      hashes: ["h1"],
      subtasks: [{ text: "sub still open", pending: true }],
    },
    { title: "Task B", status: "pending", group: "Alfa", repos: ["alfa"], hashes: [], subtasks: [] },
  ];
  const html = renderReport(
    { start: "2026-09-14", end: "2026-09-18" },
    repositories,
    "th",
    new Date("2026-09-18T12:00:00Z"),
    undefined,
    { weekPickerHtml: renderWeekPicker("x.html", "label", [], "https://example.com/weekly-report/"), tasks },
  );
  assert.match(html, /Alfa — alfa \(1 Commits\)/);
  assert.match(html, /<div class="task-group">/);
  assert.match(html, /<span class="task-title">Task A<\/span>/);
  assert.match(html, /<span class="status-badge status-complete">เสร็จแล้ว<\/span>/);
  assert.match(html, /<li>sub still open \(งานคงค้าง\)<\/li>/);
  assert.match(html, /<section id="backlog">[\s\S]*?class="pending"[\s\S]*?subtask ของ &quot;Task A&quot;/);
  assert.match(html, /<section id="backlog">[\s\S]*?<span class="task-title">Task B<\/span>/);
  assert.match(html, /<span class="commit-subject">feat: mapped<\/span>/);
  assert.deepEqual(validateReportHtml(html, 1, true), []);
});

test("requires the week picker only when asked", () => {
  const bare = "<!DOCTYPE html><html><body data-active-projects=\"0\"></body></html>";
  assert.deepEqual(validateReportHtml(bare, 0), []);
  assert.deepEqual(validateReportHtml(bare, 0, true), ["Missing week picker dropdown."]);
});

test("computes the next scheduled run delay", () => {
  // ponytail: expected values built as wall-clock dates so DST shifts cannot break the test.
  const at = (y, mo, d, h, mi) => new Date(y, mo, d, h, mi).getTime();
  // Friday 2026-09-11 16:00 local, friday 17:00 -> today 17:00.
  let now = new Date(2026, 8, 11, 16, 0);
  assert.equal(nextScheduleDelay(now, "friday", "17:00"), at(2026, 8, 11, 17, 0) - now.getTime());
  // Same slot already passed -> next friday.
  now = new Date(2026, 8, 11, 18, 0);
  assert.equal(nextScheduleDelay(now, "friday", "17:00"), at(2026, 8, 18, 17, 0) - now.getTime());
  // Everyday later today -> today 17:00.
  now = new Date(2026, 8, 11, 16, 30);
  assert.equal(nextScheduleDelay(now, "everyday", "17:00"), at(2026, 8, 11, 17, 0) - now.getTime());
  // Everyday passed -> tomorrow 17:00.
  now = new Date(2026, 8, 11, 18, 0);
  assert.equal(nextScheduleDelay(now, "everyday", "17:00"), at(2026, 8, 12, 17, 0) - now.getTime());
  // Monday 09:00 from friday -> next monday.
  now = new Date(2026, 8, 11, 16, 0);
  assert.equal(nextScheduleDelay(now, "monday", "09:00"), at(2026, 8, 14, 9, 0) - now.getTime());
  // Bad config -> undefined.
  assert.equal(nextScheduleDelay(new Date(2026, 8, 11, 16, 0), "friday", "25:00"), undefined);
  assert.equal(nextScheduleDelay(new Date(2026, 8, 11, 16, 0), "funday", "17:00"), undefined);
});

test("i18n dictionary covers every key in both languages", () => {
  assert.equal(resolveUILanguage("en"), "en");
  assert.equal(resolveUILanguage("th"), "th");
  assert.equal(resolveUILanguage("xx"), "th");
  const keys = uiKeys();
  assert.ok(keys.length > 100, `expected 100+ keys, got ${keys.length}`);
  for (const key of keys) {
    assert.ok(t("th", key).length > 0, key);
    assert.ok(t("en", key).length > 0, key);
  }
  assert.equal(fill(t("en", "ppSelected"), { s: 2, t: 5 }), "Selected 2 of 5 projects");
});

test("exports raw commit data as JSON", () => {
  const repositories = [{
    name: "alfa", path: "x", branch: "main", remote: "o",
    commits: [{ hash: "a1", date: "2026-09-10", author: "Dev", email: "d@e.com", subject: 'feat: "quoted", done', files: ["src/a.ts", "src/b.ts"], stats: { filesChanged: 2, insertions: 10, deletions: 3 } }],
  }];
  const parsed = JSON.parse(buildReportJson({ start: "2026-09-07", end: "2026-09-13" }, repositories));
  assert.equal(parsed.tool, "weekly-report-vscode");
  assert.deepEqual(parsed.period, { start: "2026-09-07", end: "2026-09-13" });
  assert.equal(parsed.repositories.length, 1);
  assert.deepEqual(parsed.repositories[0].commits[0], {
    hash: "a1", date: "2026-09-10", author: "Dev", email: "d@e.com",
    subject: 'feat: "quoted", done', filesChanged: 2, insertions: 10, deletions: 3,
    files: ["src/a.ts", "src/b.ts"],
  });
});

test("exports one CSV row per commit with RFC4180 escaping", () => {
  const repositories = [{
    name: "alfa", path: "x", branch: "main", remote: "",
    commits: [
      { hash: "a1", date: "2026-09-10", author: "Dev", email: "d@e.com", subject: 'feat: "quoted", done', files: ["src/a.ts"], stats: { filesChanged: 1, insertions: 5, deletions: 0 } },
      { hash: "b2", date: "2026-09-11", author: "Dev", email: "d@e.com", subject: "fix: plain", files: [], stats: { filesChanged: 0, insertions: 0, deletions: 0 } },
    ],
  }];
  const lines = buildReportCsv({ start: "2026-09-07", end: "2026-09-13" }, repositories).split("\r\n");
  assert.equal(lines[0], "\uFEFFperiod_start,period_end,repository,path,branch,hash,date,author,email,subject,filesChanged,insertions,deletions,files");
  assert.ok(lines[1].includes('"feat: ""quoted"", done"'), "subject is quoted and inner quotes doubled");
  assert.ok(lines[2].endsWith("0,0,0,"), "empty file list stays empty");
  assert.equal(lines.length, 4); // header + 2 rows + trailing CRLF
});
