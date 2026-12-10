export type TreeItem = { path: string; type: string; size?: number | undefined };
export type RepoInfo = { description: string | null; license?: unknown };
export type Score = { percent: number; review: string };

export const DATES = ["26/11/26", "17/12/26", "11/02/27"] as const;
export const ALL_DATES = "Todas" as const;

/** Rows whose effective date matches the filter ("Todas" keeps every row). */
export function filterByDate<T extends { date: string }>(rows: T[], date: string): T[] {
  if (date === ALL_DATES) return rows;
  return rows.filter((r) => r.date === date);
}

/**
 * Table order: highest % first, until the teacher sets a manual order; then positions win
 * and rows without one (new registrations) go last, highest % first.
 */
export function orderRows<T extends { position: number | null; percent: number | undefined }>(rows: T[]): T[] {
  const byPercent = (a: T, b: T) => (b.percent ?? -1) - (a.percent ?? -1);
  if (!rows.some((r) => r.position !== null)) return [...rows].sort(byPercent);
  return [...rows].sort((a, b) => {
    if (a.position !== null && b.position !== null) return a.position - b.position;
    if (a.position !== null) return -1;
    if (b.position !== null) return 1;
    return byPercent(a, b);
  });
}

/** True once the teacher has dragged rows into a manual order. */
export function hasManualOrder(rows: { position: number | null }[]): boolean {
  return rows.some((r) => r.position !== null);
}

/**
 * Column sorting is the visitors' automatic order: a temporary view of their own screen, available whenever
 * the lock is closed (with or without a manual order) and off with the lock open, where rows are dragged.
 * It only re-sorts what is shown; the saved manual order is never changed by it and returns when the sort is cleared.
 */
export function columnSortAllowed(teacher: boolean): boolean {
  return !teacher;
}

/** Moves `id` to the place `targetId` occupies (after it when moving down, before it when moving up). */
export function moveId(ids: string[], id: string, targetId: string): string[] {
  const from = ids.indexOf(id);
  const to = ids.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return ids;
  const next = ids.filter((x) => x !== id);
  next.splice(to, 0, id);
  return next;
}

export const SORT_KEYS = ["student", "repo", "date", "percent", "review", "approved"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type SortDir = "asc" | "desc";

/** Hidden columns as kept in the URL ("date,review"): unknown names are dropped, duplicates removed. */
export function parseHidden(value: unknown): SortKey[] {
  if (typeof value !== "string") return [];
  const names = value.split(",");
  return SORT_KEYS.filter((k) => names.includes(k));
}
type Sortable = { student: string; repo: string; date: string; percent: number | undefined; review: string | undefined; approved: boolean };

/** "dd/mm/yy" as a number that sorts chronologically. */
const dateValue = (d: string) => {
  const [dd, mm, yy] = d.split("/").map(Number);
  return (yy ?? 0) * 10000 + (mm ?? 0) * 100 + (dd ?? 0);
};

/** Sorts by one column; rows with no value for it always go last. */
export function sortRows<T extends Sortable>(rows: T[], key: SortKey, dir: SortDir): T[] {
  const value = (r: T): string | number | undefined => {
    if (key === "date") return dateValue(r.date);
    if (key === "approved") return r.approved ? 1 : 0;
    if (key === "percent") return r.percent;
    const v = r[key];
    return v === undefined ? undefined : v.toLowerCase();
  };
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
    if (typeof x === "number" && typeof y === "number") return sign * (x - y);
    return sign * String(x).localeCompare(String(y), "es");
  });
}

/** KB of real source code that earns the full 40 code points. */
export const CODE_FULL_KB = 100;

const LANGS: Record<string, string> = {
  py: "Python", js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", ts: "TypeScript", tsx: "TypeScript",
  vue: "Vue", svelte: "Svelte", java: "Java", kt: "Kotlin", php: "PHP", rb: "Ruby", go: "Go", rs: "Rust",
  c: "C", h: "C", cpp: "C++", hpp: "C++", cs: "C#", swift: "Swift", dart: "Dart", html: "HTML", htm: "HTML",
  css: "CSS", scss: "CSS", sass: "CSS", less: "CSS", sql: "SQL", sh: "Shell",
};
const GENERATED = /(^|\/)(node_modules|vendor|dist|build|target|venv|\.venv|__pycache__|\.next|coverage)\/|\.min\./;
const DOCS_DIR = /(^|\/)(docs?|documentaci[oó]n|documentation|entregables)\//;
const DOCUMENT = /\.(pdf|pptx?|docx?|odt|odp)$/;
const IMAGE = /\.(png|jpe?g|gif|svg|webp)$/;
const STOCK_IMAGE = /favicon|(^|\/)icons?\/|(^|\/)(vite|react|vue|angular|logo192|logo512)\.(svg|png)$/;
const TEST = /(^|\/)(tests?|__tests__|spec)\/|(^|\/)tests?[_.][^/]*$|[_.](test|spec)\.[a-z]+$/;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Rubric: code 40 (source-code KB, full at CODE_FULL_KB), README 15, documentation 15,
 * images 10, description 10, LICENSE 10. Code is measured from the source files in the
 * tree, never from the repo's total size, so videos, images and documents don't count as code.
 */
export function computeScore(repo: RepoInfo, tree: TreeItem[]): Score {
  const files = tree
    .filter((t) => t.type === "blob")
    .map((t) => ({ path: t.path.toLowerCase(), size: t.size ?? 0 }))
    .filter((f) => !GENERATED.test(f.path));
  const base = (p: string) => p.split("/").pop() ?? p;
  const missing: string[] = [];
  let pts = 0;

  const byLang = new Map<string, number>();
  let codeBytes = 0;
  let codeFiles = 0;
  for (const f of files) {
    const lang = LANGS[base(f.path).split(".").pop() ?? ""];
    if (!lang || !base(f.path).includes(".")) continue;
    codeBytes += f.size;
    codeFiles += 1;
    byLang.set(lang, (byLang.get(lang) ?? 0) + f.size);
  }
  const codeKb = Math.round(codeBytes / 1024);
  const code = Math.min(40, Math.round((codeBytes / 1024 / CODE_FULL_KB) * 40));
  pts += code;
  if (code < 40) missing.push(`más código (${codeKb} de ${CODE_FULL_KB} KB)`);
  const langs = [...byLang].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([l]) => l);
  const hasTests = files.some((f) => TEST.test(f.path));

  const found: string[] = [];
  if (files.some((f) => base(f.path).startsWith("readme"))) { pts += 15; found.push("README"); }
  else missing.push("README");

  const docsDir = files.some((f) => DOCS_DIR.test(f.path));
  const documents = files.filter((f) => DOCUMENT.test(f.path)).length;
  if (docsDir || documents) {
    pts += 15;
    if (docsDir) found.push("carpeta de documentación");
    if (documents) found.push(plural(documents, "documento", "documentos"));
  } else missing.push("documentación (carpeta docs o PDF/PPTX/DOCX)");

  const images = files.filter((f) => IMAGE.test(f.path) && !STOCK_IMAGE.test(f.path)).length;
  if (images) { pts += 10; found.push(plural(images, "imagen", "imágenes")); }
  else missing.push("imágenes");

  if (repo.description && repo.description.trim()) pts += 10; else missing.push("descripción");
  if (repo.license || files.some((f) => /^(licen[sc]e|copying)/.test(base(f.path)))) pts += 10;
  else missing.push("LICENSE");

  const codePart = codeFiles
    ? `${codeKb} KB de código en ${plural(codeFiles, "archivo", "archivos")} (${langs.join(", ")})${hasTests ? ", con tests" : ", sin tests"}.`
    : "Sin código fuente detectado.";
  const docsPart = found.length ? ` Incluye ${found.join(", ")}.` : "";
  const endPart = missing.length ? ` Falta: ${missing.join(", ")}.` : " Cumple con todos los requisitos.";
  return { percent: pts, review: codePart + docsPart + endPart };
}
