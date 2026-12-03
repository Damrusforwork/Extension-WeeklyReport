# Weekly Report for VS Code

Generate fact-based weekly reports from recent Git activity across multiple repositories. The HTML report is a self-contained single file (CSS embedded), and an optional API-provider call refines the summary following your Markdown Report Guide (style + structure).

## Features

- Scan multiple folders for Git repositories automatically, including nested/container repositories
- Collect commit metadata, changed files, and numeric stats (insertions/deletions)
- Deterministic, escaped HTML report as a **single self-contained file** (stylesheet inlined)
- Markdown git-log summary file (`.md`) generated alongside, grouped by project
- Configurable output: choose HTML and/or Markdown, and customize the file base names
- Custom date range (`startDate`/`endDate`), else default rolling 7 days from the generation date
- AI refinement via configurable API providers (OpenAI-compatible), following the selected Report Guide, with automatic fallback to the deterministic report
- Markdown Report Guide manager with global active selection; disable to let AI define its own style
- Author email auto-detect with a picker
- Report preview inside VS Code (HTML or Markdown, one file at a time)
- Activity Bar icon + Setup panel with Home (quick actions) and Settings tabs
- First-run onboarding prompt for new users

## Installation

### From .vsix

```powershell
code --install-extension weekly-report-vscode-0.6.0.vsix
```

### Development

```powershell
npm install
npm test          # compile + run 7 automated checks
```

Open this folder in VS Code and press `F5`. In the Extension Development Host, configure `weeklyReport.scan.folders` or use the Activity Bar icon / status-bar action.

## Usage

1. Click the `Weekly Report` icon in the Activity Bar (or the status-bar action). Adjust settings on the **ตั้งค่า** tab, then go to **หน้าแรก**.
2. In Settings: add scan folders, pick/disable the Report Guide, add an API provider (name/model/base URL/key) and Test it, choose the date range and which files to generate.
3. On Home: click **Generate Report**. If you added API providers, pick which one to use; the AI refines the report unless you skip.
4. Files are saved to the selected output folder: the self-contained `*.html`, `*.md` summary, and the Kilo prompt `.md`.
5. Use **Preview** to open the HTML in a VS Code webview (or an `.md` in the editor); open in your browser directly if preferred.

`Next Plan` is always left empty. Git metadata only — source contents, diffs, secrets, and credentials are not collected. Email delivery is not included.

## Commands

| Command | Description |
|---------|-------------|
| `Weekly Report: Generate` | Generate report from Git activity |
| `Weekly Report: Select Projects and Generate` | Open the per-run Project Selection Basket |
| `Weekly Report: Open Latest Report` / `Preview Report` | Open latest / preview any report file |
| `Weekly Report: Open Setup` | Open the Setup panel (Home + Settings tabs) |
| `Weekly Report: Open Settings` | Open extension settings JSON |
| `Weekly Report: Show Scan Result` | Show scan results in the Output Channel |
| `Weekly Report: Select Scan Folders` | Select folders to scan |
| `Weekly Report: Manage Style Guides` | Open the Markdown Report Guide Webview |
| `Weekly Report: Detect Author Email` | Detect author emails from scanned repos and pick one |
| `Weekly Report: Manage API Providers` | Manage API providers (add/test/set default/remove) |

## Settings

Settings are grouped in the native Settings editor under “Weekly Report: Scan”, “Weekly Report: Period”, and “Weekly Report: Output”. Legacy flat keys (e.g. `weeklyReport.scanFolders`) are still honored via automatic migration.

| Setting | Default | Description |
|---------|---------|-------------|
| `weeklyReport.scan.folders` | `[]` | Root folders to scan |
| `weeklyReport.period.days` | `7` | Local calendar days (1–365) when no custom range is set |
| `weeklyReport.period.startDate` / `endDate` | `""` | Custom date range; empty = rolling period |
| `weeklyReport.scan.authorMode` | `gitConfig` | `gitConfig` / `manual` / `multiple` |
| `weeklyReport.scan.authorEmails` | `[]` | Author emails for manual/multiple mode |
| `weeklyReport.scan.maxDepth` | `3` | Maximum scanning depth |
| `weeklyReport.scan.includeMergeCommits` | `false` | Include merge commits |
| `weeklyReport.output.folder` | `""` | Output folder (empty = `~/weekly-reports`) |
| `weeklyReport.output.openAfterGenerate` | `true` | Open HTML in browser after generation |
| `weeklyReport.output.language` | `th` | `th` or `en` |
| `weeklyReport.scan.includeGitStats` | `true` | Collect insertions/deletions/files changed |
| `weeklyReport.scan.includeChangedFiles` | `true` | Include changed file paths |
| `weeklyReport.scan.skipEmptyRepositories` | `true` | Exclude repos with no matching commits |
| `weeklyReport.scan.gitPath` | `git` | Git executable name or absolute path |
| `weeklyReport.output.generateHtml` | `true` | Generate the self-contained HTML report |
| `weeklyReport.output.generateMd` | `true` | Generate the Markdown summary |
| `weeklyReport.output.generatePdf` | `false` | Export the HTML report to PDF (auto-enables HTML) |
| `weeklyReport.output.htmlFileName` | `weekly-report` | HTML file base name (date suffix appended) |
| `weeklyReport.output.mdFileName` | `weekly-summary` | Markdown file base name (date suffix appended) |
| `weeklyReport.output.pdfFileName` | `weekly-report` | PDF file base name (date suffix appended) |

## Report Guide

The Report Guide Manager (`Weekly Report: Manage Style Guides`) adds `.md` files (≤ 2 MB), selects the active guide globally, opens guides, and removes custom guides. `Report Guide (Default)` is the bundled default. A guide defines both **style** (a `css` block embedded into the HTML, ≤ 200 KB) and **structure** (a `## Report Structure` section: sections, order, table columns) — the structure is applied during AI refinement; without a provider the built-in layout is used with the guide's CSS. Copy `assets/GUIDE_TEMPLATE.md` as a starter (Setup → Report Guide → ⓘ → Open Template). Disable guide usage in Setup so the AI defines its own style.

## API Providers

`Weekly Report: Manage API Providers` (or the Settings tab) manages OpenAI-compatible endpoints: name, model, base URL, and API key. Keys are stored in SecretStorage, not settings. Test validates a key, and generation picks a provider to refine the HTML. If a call fails or client output is invalid, the deterministic report is kept.

## Architecture

- `extension.ts` — VS Code API layer: Activity Bar icon, commands, settings, progress, AI refinement, handoff, preview
- `setup.ts` — Setup Webview (Home + Settings tabs)
- `manager.ts` — Markdown Report Guide Webview
- `apiProviders.ts` — API provider Webview + storage
- `folders.ts` — Scan folder management helpers
- `llm.ts` — OpenAI-compatible chat calls + report refinement
- `core.ts` — Pure logic: Git exec, parsing, single-file HTML rendering, validation (testable without VS Code API)
- `projectPicker.ts` — Session-only Project Selection Basket Webview

## Roadmap

- Report history + open-recent
- Repository exclude/alias
- Settings tree UI
- Export PDF
- Bundle with esbuild (reduce VSIX size)
- Evaluate Kilo CLI integration for fully automatic prompt submission