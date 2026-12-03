# My Report Guide

> Copy this file, rename it, then add it via **Weekly Report: Manage Style Guides** (or Setup →
> Report Guide → Add). A guide `.md` defines both the report **structure** and its **style**.
> Limits: file ≤ 2 MB; all `css` blocks together ≤ 200 KB.

## Report Structure

Describe the sections you want, their order, and any tables. During AI refinement the report is
restructured to match this section. Without an AI provider, the built-in structure is used and only
your CSS is applied.

### Required elements (data contracts — the report must keep these)

- `<!DOCTYPE html>` start and `</html>` end.
- `<main class="container" data-active-projects="N">` (N = active project count).
- Week-picker dropdown (`.week-picker`) with all its links.
- Every user-provided task with its data: title, status, completion date, owner, tester.
- Next Plan stays empty: `<p class="empty-hint"><!-- NEXT_PLAN --></p>`.

### My sections (edit this list)

1. `#overview` — report header with the period.
2. `#completed` — completed work grouped by project.
3. `#tasks` — task tracking table with columns: สถานะ, Project, งาน, เสร็จวันที่, รับผิดชอบต่อ,
   ส่งเทสวันที่, คนเทส.
4. `#issues` — problems/solutions only when Git evidence supports both.
5. `#next-plan` — always empty.

## Style

Describe colors, fonts, and spacing in words (the AI reads this), and put the real CSS in the block
below — it is embedded into the report HTML automatically.

- Font: ...
- Primary color: ...
- Status colors: complete = green, testing = blue, pending = amber, issue = red.

## Content Rules

- Use only the supplied Git data; never invent work, status, dates, or numbers.
- Never claim all tasks are complete.
- Rewrite raw commit subjects into clear summaries without changing meaning.

```css
/* Required: at least one css block. This exact CSS is embedded into the report HTML. */
:root {
  --primary: #0f172a;
  --bg: #f8fafc;
  --card: #ffffff;
  --border: #e2e8f0;
}

body {
  background: var(--bg);
  color: var(--primary);
  font-family: 'Sarabun', 'Segoe UI', sans-serif;
  line-height: 1.6;
}

section {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 1.5rem;
  margin-bottom: 1.5rem;
}
```
