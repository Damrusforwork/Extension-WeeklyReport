import type { DateRange, ReportLanguage, StyleMode, TaskMapping } from "./core";
import { extractChatContent, extractHtmlDocument, FREE_STYLE_HINT, MINIMAL_WARM_HINT } from "./core";

export interface LLMProvider {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
}

export interface RefineOptions {
  provider: LLMProvider;
  apiKey: string | undefined;
  html: string;
  styleGuide: string | undefined;
  styleMode?: StyleMode;
  extraPrompt?: string;
  range: DateRange;
  language: ReportLanguage;
  tasks?: TaskMapping[];
}

const TIMEOUT_MS = 120_000;

export async function callChatCompletion(
  provider: LLMProvider,
  apiKey: string | undefined,
  messages: Array<{ role: string; content: string }>,
): Promise<string> {
  const baseUrl = provider.baseUrl.replace(/\/+$/, "");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ model: provider.model, messages, temperature: 0.2 }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`LLM API returned ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = extractChatContent(data);
  if (!content) {
    throw new Error("LLM returned no content.");
  }
  return content;
}

export async function refineReportHtml(options: RefineOptions): Promise<string> {
  const system = `You are a senior technical writer. Refine the given weekly report HTML.
The report guide in the user message defines the report structure and style: follow its sections, order, tables, and column definitions. You may add, remove, reorder, or rename sections and change how tasks are presented (list or table) to match the guide.
Additional user instructions (if present in the user message) take precedence: they may request new sections, regrouping, or removing empty sections — follow them.
Hard contracts (the report is rejected without them): start with "<!DOCTYPE html>", end with "</html>", keep <main class="container" data-active-projects="N"> with N unchanged, and preserve the week-picker dropdown (class "week-picker") with all its links exactly as given.
Preserve every task's data — title, status, completion date, owner, tester — and every backlog (#backlog pending) item. Never invent, remove, or change task data; only its presentation may follow the guide.
Never claim all tasks are complete.
Return ONLY the complete HTML document, starting with "<!DOCTYPE html>".`;

  const user = [
    "Report guide rules:",
    options.styleGuide ?? (options.styleMode === "off" ? FREE_STYLE_HINT : MINIMAL_WARM_HINT),
    "",
    ...(options.extraPrompt ? ["Additional user instructions:", options.extraPrompt, ""] : []),
    `Report period: ${options.range.start} through ${options.range.end}, inclusive. Language: ${options.language}.`,
    ...(options.tasks && options.tasks.length > 0
      ? ["", "User-provided task mapping (only source for task names/status):", JSON.stringify(options.tasks, null, 2)]
      : []),
    "",
    "Current report HTML:",
    options.html,
  ].join("\n");

  const raw = await callChatCompletion(
    options.provider,
    options.apiKey,
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  );
  return extractHtmlDocument(raw);
}