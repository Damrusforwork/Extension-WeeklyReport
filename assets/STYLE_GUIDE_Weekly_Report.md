# Weekly Report Style Guide Summary

> Summary of the Weekly Report UI Style Guide with sidebar navigation (bundled default Report Guide, `assets/STYLE_GUIDE_Weekly_Report.md`). The `css` block below is the reference implementation.

## Report Structure

This guide defines both **style** (the `css` block at the end) and **structure** (this section).
During AI refinement the report structure follows this section; the deterministic fallback keeps the
built-in layout.

### Required elements (data contracts — never remove)

- `<!DOCTYPE html>` start and `</html>` end.
- `<main class="container" data-active-projects="N">` where N = active project count.
- Week-picker dropdown (`.week-picker`) with every week link, before the header.
- Every task the user provides, with its data: title, status, completion date, owner, tester.
- Next Plan stays empty: `<p class="empty-hint"><!-- NEXT_PLAN --></p>`.

### Sections (default order)

| ID | Heading | Content |
|----|---------|---------|
| `#overview` | report header | period, project count |
| `#completed` | ✅ งานที่ดำเนินการเสร็จแล้ว | project sections with mapped commits |
| `#testing` | 🟢 งานที่รอทดสอบ | tasks pending testing |
| `#backlog` | 🟡 งานคงค้าง | pending tasks/subtasks |
| `#issues` | 🔴 ปัญหา / อุปสรรค | only with Git evidence |
| `#tasks` | 🗺️ Mapping from Commits | task tracking table (below) |
| `#focus` | 🎯 Areas of Focus | Project/Area/Commits/Details table |
| `#next-plan` | 🧭 Next Plan | always empty |

### Task tracking table (`#tasks`)

Table format (not a list). Mandatory columns:

| Column | Purpose |
|--------|---------|
| สถานะ | Status badge (`status-complete` / `status-testing` / `status-pending` / `status-issue`) |
| Project | Project name — **mandatory** (e.g. POS Iris, TCC, Alfa) |
| งาน | Task title |
| เสร็จวันที่ | Completion date DD/MM/YYYY (range allowed, e.g. 22-24/09/2026) |
| รับผิดชอบต่อ | Person responsible for the next step |
| ส่งเทสวันที่ | Date sent to testing, or `-` |
| คนเทส | Tester name, or `ไม่มี` |

## Layout

- Grid: `.report-layout` = block with `1rem` padding on mobile, `200px 1fr` from `768px`, `240px 1fr` with `max-width: 1280px` from `1200px`.
- Desktop: sticky sidebar card (`top: 1.5rem`) + main `.container` that fills the remaining width.
- Mobile (below `768px`): single column, sidebar hidden, `.mobile-nav-toggle` button toggles `.open` on `.report-sidebar`.
- Print: hide sidebar, toggle and week picker; flat shadows, white background.

## Color Palette

### Core CSS Tokens (reference only — the applied CSS is the css block at the end of this file)

```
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

### Status Colors

| Status | Color | Hex |
|---|---|---|
| Complete | Green | `#10b981` |
| Pending | Amber | `#f59e0b` |
| Testing | Blue | `#3b82f6` |
| Issue | Red | `#ef4444` |

### Badge Backgrounds

| Badge | Background | Text |
|---|---|---|
| `.status-complete` | `#d1fae5` | `#065f46` |
| `.status-pending` | `#fef3c7` | `#92400e` |
| `.status-testing` | `#dbeafe` | `#1e40af` |
| `.status-issue` | `#fee2e2` | `#991b1b` |
| Next Plan card | `#eff6ff` (border `#3b82f6` 2px solid) | — |

## Typography

- Thai / body: `'Sarabun', 'Segoe UI', sans-serif` (Google Fonts: Inter + Sarabun).
- Headings / numbers: `'Inter', 'Segoe UI', sans-serif`.
- Body line-height: `1.6`.

| Element | Size | Weight |
|---|---:|---:|
| Page Title (`report-header h1`) | `1.55rem` mobile / `1.9rem` from `768px` | `700` |
| KPI Number (`.stat-card .number`) | `1.9rem` | `700` |
| Section Heading (`section h2`) | `1.15rem` | `700` |
| Project Heading (`.project-section h3`) | `0.98rem` | `600` |
| Body / Table | `0.9rem` | `400` |
| Task Meta | `0.8rem` monospace | `400` |
| Badge | `0.72rem` pill (`border-radius: 999px`) | `700` |

## Component Classes

- **Header**: `report-header#overview` gradient background + `.eyebrow`.
- **Summary Cards**: `summary-grid` > `stat-card` (`.green`, `.blue`, `.amber`, `.red`) each with `.number` + `.label` spans.
- **Section**: `section` card (white, border, shadow) with `h2` heading bearing emoji.
- **Project**: `project-section` with `h3` = `<repo name> (N Commits)`.
- **Task List**: `achievement-list li` = `span.task-content` (`span.task-title` + `span.task-meta`) + `span.status-badge`.
- **Task Variants**: `li.testing` (blue, ● marker), `li.pending` (amber, ◐ marker); default green with ✓ marker via `.task-title::before`.
- **Issue**: `issue-item` (`.has-issue` red bg, `.no-issue` green bg) with `p.solution-text`.
- **Table**: `table-wrap` > `table`, dark `th`, row hover highlight.
- **Next Plan**: `div.next-plan#next-plan` blue card, `h2` + `p.empty-hint` containing only `<!-- NEXT_PLAN -->`.
- **Sidebar**: `report-sidebar` white sticky card (`top: 1.5rem`, `200px`/`240px` wide); `.sidebar-title` + `.sidebar-nav` (hover `.active` blue pill).

## Sidebar Navigation

Emoji + short names mapping to section IDs (same set as the deterministic report):

| Menu | Section |
|---|---|
| 📊 ภาพรวม | `#overview` |
| ✅ งานเสร็จแล้ว | `#completed` |
| 🟢 งานรอทดสอบ | `#testing` |
| 🟡 งานคงค้าง | `#backlog` |
| 🔴 ปัญหา/อุปสรรค | `#issues` |
| 🎯 Areas of Focus | `#focus` |
| 🧭 Next Plan | `#next-plan` |

Section headings (in this order): `✅ งานที่ดำเนินการเสร็จแล้ว`, `🟢 งานที่รอทดสอบ`, `🟡 งานคงค้าง`, `🔴 ปัญหา / อุปสรรค`, `🎯 Areas of Focus`, `🧭 Next Plan`. Sections without data keep the heading with `<p class="empty-hint">-</p>`.

## Interactive Navigation

Inline script (scroll event): set `.active` on the sidebar link matching the section currently in viewport; default to `#overview`.

- Mobile: `.mobile-nav-toggle` (fixed top-right, ☰) toggles `.open` on the sidebar; clicking a nav link closes it.
- Desktop: sidebar always visible; toggle hidden.
- Both hidden in print.

## Content Rules (Skill)

- Git metadata is the only source of truth; group achievements by repository.
- Replace raw commit wording with clearer summaries without changing meaning.
- Add Issues & Solutions only when evidence supports both problem and resolution.
- Never invent completion status; never claim all tasks complete.
- Keep `<!-- NEXT_PLAN -->` empty: preserve exactly `<p class="empty-hint"><!-- NEXT_PLAN --></p>` inside the `next-plan` card.
- Do not add external stylesheets; all report CSS lives in the css block below.

## Embedded Report CSS (single-file styling)

No separate `.css` file is used. The generator extracts every css fenced block from this guide and embeds it into the report HTML. Edit colors, layout, and component classes here — this file alone defines the full report style.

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
  --radius-sm: 6px;
  --radius-md: 10px;
  --radius-lg: 12px;
  --shadow-card: 0 2px 8px rgba(0,0,0,0.06);
  --shadow-hero: 0 4px 20px rgba(0,0,0,0.15);
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: 'Sarabun', 'Segoe UI', sans-serif;
  background: var(--bg);
  color: var(--primary);
  line-height: 1.6;
}
h1, h2, h3, .number { font-family: 'Inter', 'Segoe UI', sans-serif; }
a { color: var(--accent); }

/* mobile first */
.report-layout { display: block; padding: 1rem; }
.mobile-nav-toggle {
  display: inline-flex; align-items: center; gap: .45rem;
  background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-md);
  padding: .5rem .8rem; margin-bottom: 1rem; cursor: pointer;
  font-family: 'Sarabun', sans-serif; font-size: .95rem; color: var(--primary);
  box-shadow: var(--shadow-card);
}
.report-sidebar {
  display: none; position: static; max-height: none; margin-bottom: 1rem;
  background: var(--card); border: 1px solid var(--border);
  border-radius: var(--radius-md); box-shadow: var(--shadow-card); padding: 1rem;
}
.report-sidebar.open { display: block; }
.sidebar-title {
  font-family: 'Inter', sans-serif; font-size: .75rem; font-weight: 700;
  letter-spacing: .08em; text-transform: uppercase; color: var(--secondary);
  margin-bottom: .6rem;
}
.sidebar-nav { display: flex; flex-direction: column; gap: .2rem; }
.sidebar-nav a {
  display: block; padding: .45rem .6rem; border-radius: var(--radius-sm);
  text-decoration: none; color: var(--secondary); font-size: .92rem;
}
.sidebar-nav a:hover { background: var(--bg); color: var(--primary); }
.sidebar-nav a.active { background: #eff6ff; color: var(--accent); font-weight: 600; }
.container { min-width: 0; }

/* header */
.report-header {
  background: linear-gradient(135deg, var(--primary), var(--secondary));
  color: #fff; padding: 2rem 1.5rem; border-radius: var(--radius-lg);
  box-shadow: var(--shadow-hero); margin-bottom: 1.25rem;
}
.report-header .eyebrow {
  margin: 0 0 .35rem; font-family: 'Inter', sans-serif; font-size: .75rem;
  letter-spacing: .16em; text-transform: uppercase; opacity: .75;
}
.report-header h1 { margin: 0 0 .4rem; font-size: 1.55rem; }
.report-header p { margin: 0; opacity: .9; font-size: .95rem; }

/* summary */
.summary-grid {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: .75rem; margin-bottom: 1.25rem;
}
.stat-card {
  background: var(--card); border: 1px solid var(--border);
  border-radius: var(--radius-md); box-shadow: var(--shadow-card);
  padding: 1rem; text-align: center; border-top: 4px solid var(--border);
}
.stat-card .number { display: block; font-size: 1.9rem; font-weight: 700; }
.stat-card .label { color: var(--secondary); font-size: .85rem; }
.stat-card.green { border-top-color: var(--success); }
.stat-card.green .number { color: var(--success); }
.stat-card.blue { border-top-color: var(--accent); }
.stat-card.blue .number { color: var(--accent); }
.stat-card.amber { border-top-color: var(--warning); }
.stat-card.amber .number { color: var(--warning); }
.stat-card.red { border-top-color: var(--danger); }
.stat-card.red .number { color: var(--danger); }

/* sections */
section {
  background: var(--card); border: 1px solid var(--border);
  border-radius: var(--radius-md); box-shadow: var(--shadow-card);
  padding: 1.25rem; margin-bottom: 1.25rem;
}
section h2 {
  margin: 0 0 1rem; font-size: 1.15rem;
  padding-bottom: .6rem; border-bottom: 1px solid var(--border);
}
.project-section { margin-bottom: 1.4rem; }
.project-section:last-child { margin-bottom: 0; }
.project-section h3 { margin: 0 0 .7rem; font-size: .98rem; color: var(--accent); }

.achievement-list { list-style: none; margin: 0; padding: 0; }
.achievement-list > li {
  position: relative; padding: .7rem .85rem .7rem 2rem;
  background: #f0fdf4; border-left: 3px solid var(--success);
  border-radius: var(--radius-sm); margin-bottom: .5rem;
}
.achievement-list > li::before {
  content: "\2713"; position: absolute; left: .7rem; top: .7rem;
  color: var(--success); font-weight: 700;
}
.achievement-list > li.testing { background: #eff6ff; border-left-color: var(--accent); }
.achievement-list > li.testing::before { content: "\25CF"; color: var(--accent); font-size: .7rem; top: .95rem; }
.achievement-list > li.pending { background: #fffbeb; border-left-color: var(--warning); }
.achievement-list > li.pending::before { content: "\25D0"; color: var(--warning); }

.task-content { display: block; }
.task-title { display: block; font-weight: 600; font-size: .95rem; }
.task-meta { display: block; font-size: .8rem; color: var(--secondary); margin-top: .2rem; }
.subtasks { list-style: none; margin: .45rem 0 0; padding: 0; }
.subtasks li {
  position: relative; padding-left: 1.1rem; margin-top: .2rem;
  font-size: .85rem; color: var(--secondary);
}
.subtasks li::before { content: "\2014"; position: absolute; left: 0; color: #94a3b8; }
code {
  background: #f1f5f9; border: 1px solid var(--border); border-radius: 4px;
  padding: 0 .25rem; font-size: .82em; color: var(--secondary);
}

/* badges */
.status-badge {
  display: inline-block; padding: .2rem .6rem; border-radius: 999px;
  font-size: .75rem; font-weight: 600; white-space: nowrap;
}
.status-complete { background: #d1fae5; color: #065f46; }
.status-pending { background: #fef3c7; color: #92400e; }
.status-testing { background: #dbeafe; color: #1e40af; }
.status-issue { background: #fee2e2; color: #991b1b; }

/* issues */
.issue-item { border-radius: var(--radius-sm); padding: .9rem 1rem; }
.issue-item.no-issue { background: #f0fdf4; }
.issue-item.has-issue { background: #fee2e2; }
.solution-text { margin: .15rem 0; font-size: .9rem; color: var(--secondary); }

/* tables */
table { width: 100%; border-collapse: collapse; font-size: .88rem; }
th {
  background: var(--primary); color: #fff; text-align: left;
  padding: .6rem .7rem; font-family: 'Inter', sans-serif; font-size: .8rem;
  font-weight: 600;
}
td { padding: .55rem .7rem; border-bottom: 1px solid var(--border); vertical-align: top; }
tbody tr:last-child td { border-bottom: none; }
tbody tr:hover { background: var(--bg); }

/* next plan */
.next-plan {
  background: #eff6ff; border: 1px solid var(--accent);
  border-radius: var(--radius-md); padding: 1.25rem; margin-bottom: 1.25rem;
}
.next-plan h2 { margin: 0 0 .5rem; font-size: 1.05rem; border: none; padding: 0; }
.empty-hint { margin: 0; color: var(--secondary); font-size: .9rem; }

footer { text-align: center; color: var(--secondary); font-size: .8rem; padding: 1rem 0 2rem; }

/* week picker */
.week-picker { display: flex; justify-content: flex-end; margin-bottom: 1rem; position: relative; }
.week-picker-card {
  background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-md);
  box-shadow: var(--shadow-card); padding: .7rem 1rem; min-width: 260px;
}
.week-picker-btn {
  display: flex; justify-content: space-between; align-items: center; gap: .75rem;
  width: 100%; background: none; border: none; cursor: pointer;
  font-family: 'Sarabun', sans-serif; color: var(--primary); text-align: left;
}
.week-picker-label { font-weight: 700; font-size: .95rem; }
.week-picker-current { color: var(--secondary); font-size: .85rem; }
.week-picker-caret { color: var(--secondary); transition: transform .15s; }
.week-picker-btn[aria-expanded="true"] .week-picker-caret { transform: rotate(180deg); }
.week-dropdown {
  display: none; position: absolute; right: 0; top: calc(100% + .35rem); z-index: 40;
  background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-md);
  box-shadow: var(--shadow-hero); max-height: 340px; overflow-y: auto;
  min-width: 300px; padding: .35rem;
}
.week-dropdown.open { display: block; }
.week-dropdown a {
  display: flex; align-items: center; gap: .5rem; padding: .5rem .6rem;
  border-radius: var(--radius-sm); color: var(--secondary); text-decoration: none; font-size: .9rem;
}
.week-dropdown a:hover { background: var(--bg); color: var(--primary); }
.week-dropdown a.active { background: #eff6ff; color: var(--accent); font-weight: 600; }
.week-dot { width: 8px; height: 8px; border-radius: 50%; background: #cbd5e1; flex: none; }
.week-dropdown a.active .week-dot { background: var(--success); }

/* tablet */
@media (min-width: 768px) {
  .mobile-nav-toggle { display: none; }
  .report-sidebar { display: block; position: sticky; top: 1.5rem; align-self: start; max-height: calc(100vh - 3rem); overflow-y: auto; width: 200px; }
  .report-layout { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 1.5rem; }
  .summary-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .report-header h1 { font-size: 1.9rem; }
}
/* desktop */
@media (min-width: 1200px) {
  .report-layout { grid-template-columns: 240px minmax(0, 1fr); max-width: 1280px; margin: 0 auto; }
  .report-sidebar { width: 240px; }
}
/* print */
@media print {
  .report-sidebar, .mobile-nav-toggle, .week-picker { display: none; }
  body { background: #fff; }
  section, .report-header, .next-plan { box-shadow: none; }
}

/* --- kept: extension-only markup (core.ts renderReport) --- */
.repo-meta {
  font-size: 0.8rem;
  color: #64748b;
  font-family: 'Courier New', monospace;
  margin-bottom: 0.75rem;
  overflow-wrap: anywhere;
}
.commit-list { list-style: none; margin: 0; padding: 0; }
.commit-list li {
  background: #f0fdf4;
  border-left: 3px solid var(--success);
  border-radius: var(--radius-sm);
  padding: 0.7rem 1rem;
  margin-bottom: 0.5rem;
}
.commit-subject { font-weight: 600; color: var(--primary); display: block; }
.commit-subject::before { content: "\2713  "; color: var(--success); }
.commit-meta,
.commit-files {
  font-size: 0.8rem;
  color: #64748b;
  font-family: 'Courier New', monospace;
  display: block;
}
.commit-files { overflow-wrap: anywhere; }
.table-wrap { overflow-x: auto; }
```
