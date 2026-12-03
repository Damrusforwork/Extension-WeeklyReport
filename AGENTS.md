# AGENTS.md

## Project Overview

Weekly Report Generator for VS Code (`weekly-report-vscode` v0.6.3). Scans configured folders for Git repositories, collects the current developer's recent Git activity, and prepares a single weekly HTML report. Git metadata is the source of truth; Kilo Code refines the summary; the stylesheet is fixed; email delivery is out of scope.

## Stack

- Language: TypeScript (VS Code extension)
- Runtime: Node.js
- Main entry: `./out/extension.js` (compiled)
- Dev deps: `@types/node`, `@types/vscode`, `typescript`
- Single package, no build tooling beyond `tsc`

## Commands

| Task | Command |
|------|---------|
| Compile | `npm run compile` (`tsc -p .`) |
| Test | `npm test` (compiles then runs `node test/core.test.js`) |
| Watch | `npm run watch` (`tsc -watch -p .`) |

There is no separate lint script. Use TS compilation as the type/lint gate.

## Project Structure

- `src/` — TypeScript source (compiled to `out/`)
- `out/` — compiled extension output
- `test/core.test.js` — Node built-in test runner checks (git parsing + deterministic HTML rendering)
- `templates/` — report stylesheet/templates
- `assets/` — bundled Markdown Report Guide (style + structure) and `GUIDE_TEMPLATE.md` starter (shipped in vsix)
- `skills/` — Weekly Report skill
- `PROJECT_ROADMAP_AND_STATUS.md` — single source of truth for roadmap/status; keep in sync

## Workflow Rules

1. **Confirm first** — restate the task, files touched, and approach before starting work. Do not execute before user confirmation.
2. **Roadmap sync** — read `PROJECT_ROADMAP_AND_STATUS.md` before changes; update it after any feature/fix/refactor/dependency change.
3. **Test gate** — run `npm test` after non-trivial changes; a usable report must survive even if Kilo Code is unavailable.
4. **Keep determinism** — the core report renderer is deterministic and escaped. Do not introduce non-deterministic output in the render path.
5. **Privacy** — collect commit metadata, changed paths, numeric stats only. Never read source contents or diffs.
6. **Kilo Code handoff** — integration uses the contributed "Add to Kilo Code" command; a supported arbitrary-prompt API does not exist yet.
7. **No email** — email delivery is explicitly out of scope; do not reintroduce it.
8. **Always sync docs after every change** — whenever anything in the project is changed or edited, you MUST update all of the following in the same task, reflecting the actual state:
   - `PROJECT_ROADMAP_AND_STATUS.md` (status, features, decisions, change history)
   - `MD/project-summary/21082026-project-summary.md` (Thai project summary)
   - `HTML/project-summary/22082026-project-summary.html` (HTML project summary, same content as the MD)
   - After every fix, list the synced doc files in the final summary (which of the above were updated).

## Output / Build Artifact

- `npm test` must pass before packaging.
- Package with `vsce` to produce `weekly-report-vscode-<version>.vsix`.
- Verify the packaged artifact before marking a version complete.

## Commits

- Do not commit unless explicitly asked.

## Known Constraints

- VS Code version requirement: `^1.96.0`.
- Guide files can be large (up to 2 MB); a custom Report Guide overrides the bundled default when selected. Guide structure applies only during AI refinement; without a provider the deterministic built-in layout is used with the guide's CSS.
- Date-safe: `days` setting (1–365) for inclusive local rolling period.

## Mapping from Commits — Task Tracking Table

The `#tasks` section uses a **table format** (not a list) with these mandatory columns:

| Column | Header | Purpose |
|--------|--------|---------|
| สถานะ | `สถานะ` | Status badge |
| Project | `Project` | **Project name is mandatory** |
| งาน | `งาน` | Task title |
| เสร็จวันที่ | `เสร็จวันที่` | Completion date (DD/MM/YYYY) |
| รับผิดชอบต่อ | `รับผิดชอบต่อ` | Person responsible for next step |
| ส่งเทสวันที่ | `ส่งเทสวันที่` | Date sent to testing (DD/MM/YYYY or `-`) |
| คนเทส | `คนเทส` | Tester name or `ไม่มี` |

**Rule**: Every task row must include the project name in the `Project` column. This ensures the report is self-contained and traceable regardless of who generates it.
