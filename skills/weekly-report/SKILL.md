---
name: weekly-report
description: Generate or refine a single factual HTML development report from supplied Git commit metadata, changed file paths, and numeric stats. Use for weekly or biweekly Git activity summaries that must group achievements by project, map commits to user-provided tasks/subtasks, include a week-picker dropdown, and leave Next Plan empty.
---

# Weekly Report

> Report structure and style come from the active **Report Guide** selected in the extension
> (default: `assets/STYLE_GUIDE_Weekly_Report.md`). The sections below describe the default
> guide; when the user selects a custom guide, its `## Report Structure` takes precedence.

1. Treat the supplied Git metadata and the task mapping the user provides as the only source of truth.
2. Group achievements by repository and combine related commits only when the user says the repos belong to one project.
3. Replace raw commit wording with clearer summaries without changing its meaning.
4. Add Issues & Solutions only when evidence supports both the problem and its resolution.
5. Derive Areas of Focus from actual commit subjects and changed paths.
6. Never read source contents, diffs, `.env` files, credentials, secrets, or binaries.
7. Never invent completion status or claim that all tasks are complete.
8. Produce one HTML report and keep it self-contained (embedded `<style>`).
9. Do not modify the stylesheet.
10. Preserve the week-picker dropdown and all its links.
11. Preserve the user-provided task/subtask structure, statuses, and backlog items.
12. Preserve an empty Next Plan block containing only `<!-- NEXT_PLAN -->`.
13. Validate that the active project and commit totals match the supplied data before saving.

## Layout Structure

The report uses a 2-column layout with sidebar navigation on desktop.

```
<div class="report-layout">
  <aside class="report-sidebar">
    <div class="sidebar-title">เมนูรายงาน</div>
    <nav class="sidebar-nav">
      <a href="#overview">📊 ภาพรวม</a>
      <a href="#completed">✅ งานเสร็จแล้ว</a>
      <a href="#testing">🟢 งานรอทดสอบ</a>
      <a href="#backlog">🟡 งานคงค้าง</a>
      <a href="#issues">🔴 ปัญหา/อุปสรรค</a>
      <a href="#focus">🎯 Areas of Focus</a>
      <a href="#next-plan">🧭 Next Plan</a>
    </nav>
  </aside>

  <main class="container">
    <div class="week-picker">...</div>
    <header class="report-header" id="overview">...</header>
    <div class="summary-grid">...</div>
    <section id="completed">...</section>
    <section id="testing">...</section>
    <section id="backlog">...</section>
    <section id="issues">...</section>
    <section id="focus">...</section>
    <div class="next-plan" id="next-plan">...</div>
    <footer>...</footer>
  </main>
</div>
```

## Week Picker Dropdown

Card at the top-right of `<main>` (before the header). Rendered only when both VS Code settings are set: `weeklyReport.output.reportIndexPath` and `weeklyReport.output.reportBaseUrl` (defaults empty).

| Rule | Detail |
|------|--------|
| Data source | `weeklyReport.output.reportIndexPath` (skip URLs/notes); includes `.html`, `.md`, `.pdf` |
| Base URL | `{weeklyReport.output.reportBaseUrl}<filename>` (trailing slash on the setting is optional) |
| Label | `{Author}_Weekly_Report_{dd}-{dd}_{M}_{YYYY}` → "7 กันยายน 2569 – 11 กันยายน 2569" (full Thai month, BE = CE + 543) |
| Order | Newest → oldest |
| Active | Current week: `class="active"` + green dot, links to itself |
| Behavior | Toggle button, close on outside click/Escape, scroll (`max-height: 340px`) |
| Print | Hidden via `@media print` |

Classes: `.week-picker`, `.week-picker-card`, `.week-picker-btn` (`aria-expanded`), `.week-dropdown.open`, `.week-dot`, `a.active`.

After a report is created, append the new filename to `report-date.md` (one filename per line, blank-line separated) only if it is not already listed.

## Task / Subtask Mapping

Use when the user defines tasks instead of a raw commit list.

```html
<div class="project-section">
  <h3>Alfa — alfa-backend + alfa-frontend (12 Commits)</h3>
  <div class="task-group">
    <ul class="achievement-list">
      <li>
        <span class="task-content">
          <span class="task-title">{task หลัก}</span>
          <ul class="subtasks">
            <li>{subtask} (งานคงค้าง)</li>
          </ul>
        </span>
        <span class="status-badge status-complete">เสร็จแล้ว</span>
      </li>
    </ul>
  </div>
  <ul class="commit-list">
    <li>
      <span class="commit-subject">{commit subject}</span>
      <span class="commit-note">{รายละเอียดภาษาไทย}</span>
      <span class="commit-meta">{date} · {hash} · {author} · {n} ไฟล์ที่เปลี่ยน (+x/-y)</span>
      <span class="commit-files">{changed paths}</span>
    </li>
  </ul>
</div>
```

- Merge repos of the same project only when the user says so (e.g. Alfa = alfa-backend + alfa-frontend).
- Map each commit under the task the user assigned it to.
- `.commit-note` carries the user's Thai explanation when provided.
- `li.pending` = `#fffbeb` / orange marker `◐`; `li.testing` = `#eff6ff` / blue marker `●`.
- A pending subtask (text + `(งานคงค้าง)`) is repeated in the Backlog section.

Badges: `status-complete` (เสร็จแล้ว), `status-testing` (รอทดสอบ), `status-pending` (กำลังดำเนินการ), `status-issue`.

## Mapping from Commits (Task Tracking Table)

Section `#tasks` with heading `🗺️ Mapping from Commits` uses a **table** (not a list) to track task status with full accountability.

### Required Columns

| Column | Thai Header | Description |
|--------|------------|-------------|
| สถานะ | `สถานะ` | Status badge (`status-complete`, `status-testing`, `status-pending`, `status-issue`) |
| Project | `Project` | Project name (e.g. POS Iris, TCC, Alfa) — **must be included** |
| งาน | `งาน` | Task title (short, descriptive) |
| เสร็จวันที่ | `เสร็จวันที่` | Completion date (DD/MM/YYYY or range DD-DD/MM/YYYY) |
| รับผิดชอบต่อ | `รับผิดชอบต่อ` | Person responsible for next step / follow-up |
| ส่งเทสวันที่ | `ส่งเทสวันที่` | Date sent to testing (DD/MM/YYYY or `-` if not yet) |
| คนเทส | `คนเทส` | Tester name or `ไม่มี` if no tester assigned |

### HTML Template

```html
<section id="tasks">
  <h2>🗺️ Mapping from Commits</h2>
  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th>สถานะ</th>
          <th>Project</th>
          <th>งาน</th>
          <th>เสร็จวันที่</th>
          <th>รับผิดชอบต่อ</th>
          <th>ส่งเทสวันที่</th>
          <th>คนเทส</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><span class="status-complete">เสร็จแล้ว</span></td>
          <td>{project name}</td>
          <td>{task title}</td>
          <td>{completion date}</td>
          <td>{responsible person}</td>
          <td>{test date or -}</td>
          <td>{tester name or ไม่มี}</td>
        </tr>
      </tbody>
    </table>
  </div>
</section>
```

### Rules

1. **Project column is mandatory** — every task row must include the project name.
2. **รับผิดชอบต่อ** = person who owns the next action (not the task doer).
3. **ส่งเทสวันที่** = the date testing was initiated; use `-` if not yet sent.
4. **คนเทส** = tester name; use `ไม่มี` if no tester is assigned.
5. All dates use DD/MM/YYYY format (Thai convention).
6. Keep the table even if some cells have `-` or `ไม่มี` — never omit columns.

## Sections

- **Completed (`#completed`)** — project sections with task groups and mapped commits; unmapped commits stay in a plain `commit-list` under their repo.
- **Testing (`#testing`)** — tasks with status testing; `.testing` variant.
- **Backlog (`#backlog`)** — pending tasks and pending subtasks; `.pending` + `status-pending`; `.task-meta` names the parent task and root cause/fix status.
- **Issues (`#issues`)** — `.issue-item.has-issue` or `.no-issue`.
- **Areas of Focus (`#focus`)** — Project/Area/Commits/Details table.
- **Next Plan (`#next-plan`)** — always empty (`<!-- NEXT_PLAN -->`).

## CSS Variables

```css
:root {
  --primary: #0f172a;
  --secondary: #334155;
  --accent: #3b82f6;
  --success: #10b981;
  --warning: #f59e0b;
  --danger: #ef4444;
  --bg: #f8fafc;
  --card: #ffffff;
  --border: #e2e8f0;
}
```

## Status Mapping

- Complete → Green (`#10b981`, badge `#d1fae5`)
- Testing → Blue (`#3b82f6`, badge `#dbeafe`)
- Pending → Amber (`#f59e0b`, badge `#fef3c7`)
- Issue → Red (`#ef4444`, badge `#fee2e2`)

## Responsive Rules

- Breakpoint: `900px`
- Mobile: sidebar hidden, toggle button visible, single column
- Print: hide sidebar, toggle, and week picker; remove shadows

## Interactive Navigation

Include a script that sets `.active` on the sidebar link matching the section in view, and a script that toggles the week picker (close on outside click/Escape).

## Process

1. Ask the user for the period and for the task/subtask mapping (task title, status, repos, commits, subtasks, which subtasks are pending). Never invent tasks or statuses.
2. Collect Git metadata for the period.
3. Build the report with the week-picker dropdown and the task mapping; keep Next Plan empty.
4. Save the report; when `weeklyReport.output.reportIndexPath` is set, append its filename to that index file if absent.
