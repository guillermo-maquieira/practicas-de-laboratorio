import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { computeScore, DATES, ALL_DATES, filterByDate, orderRows, moveId, sortRows, columnSortAllowed, parseHidden, SORT_KEYS, type Score, type SortKey, type SortDir } from "@/lib/pdl";
import { supabase } from "@/integrations/supabase/client";
import { teacherUpdate, teacherDelete, teacherReorder } from "@/lib/teacher.functions";

type Search = { sort?: SortKey; dir?: SortDir; hide?: string };
const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "student", label: "Alumno" }, { key: "repo", label: "Repositorio" }, { key: "date", label: "Fecha" },
  { key: "percent", label: "Progreso %" }, { key: "review", label: "Revisión" }, { key: "approved", label: "Rinde" },
];

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): Search => {
    const out: Search = {};
    const hide = parseHidden(search["hide"]).join(",");
    if (hide) out.hide = hide;
    const sort = SORT_KEYS.find((k) => k === search["sort"]);
    if (sort) { out.sort = sort; out.dir = search["dir"] === "desc" ? "desc" : "asc"; }
    return out;
  },
  head: () => ({
    meta: [
      { title: "PDL – Prácticas de Laboratorio" },
      { name: "description", content: "Registro de alumnos y progreso de sus repositorios de GitHub." },
      { property: "og:title", content: "PDL – Prácticas de Laboratorio" },
      { property: "og:description", content: "Registro de alumnos y progreso de sus repositorios de GitHub." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

type Student = { id: string; name: string; last: string; repo: string; date: string; position: number | null };
type Override = { percent?: number | undefined; review?: string | undefined; date?: string | undefined; approved?: boolean | undefined };
type Result = { score: Score | null; fail?: string | undefined };
type Cached = Result & { at: number };
const TTL = 30 * 60 * 1000;
const FAIL_TTL = 2 * 60 * 1000;
const CACHE = "pdl-cache-v2";
const PIN = "8954";
const load = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? "") as T; } catch { return d; } };
const save = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));

async function analyse(repo: string): Promise<Result> {
  const c = load<Record<string, Cached>>(CACHE, {})[repo];
  if (c && Date.now() - c.at < (c.score ? TTL : FAIL_TTL)) return { score: c.score, fail: c.fail };
  const put = (r: Result) => {
    const all = load<Record<string, Cached>>(CACHE, {});
    all[repo] = { at: Date.now(), ...r };
    save(CACHE, all);
    return r;
  };
  // GitHub refused or was unreachable: keep the last good result instead of scoring an incomplete answer.
  const unavailable: Result = c?.score
    ? { score: c.score }
    : { score: null, fail: "GitHub no respondió. Recargá la página en unos minutos." };
  try {
    const [r, t] = await Promise.all([
      fetch(`https://api.github.com/repos/${repo}`),
      fetch(`https://api.github.com/repos/${repo}/git/trees/HEAD?recursive=1`),
    ]);
    if (r.status === 404) return put({ score: null, fail: "El repositorio no existe o es privado." });
    if (!r.ok) return unavailable;
    let tree = [];
    if (t.ok) tree = (await t.json()).tree ?? [];
    else if (t.status !== 409 && t.status !== 404) return unavailable; // 409/404 = empty repo
    return put({ score: computeScore(await r.json(), tree) });
  } catch { return unavailable; }
}

// Students sharing a repo share one request.
const inflight = new Map<string, Promise<Result>>();
function fetchScore(repo: string): Promise<Result> {
  let p = inflight.get(repo);
  if (!p) { p = analyse(repo).finally(() => inflight.delete(repo)); inflight.set(repo, p); }
  return p;
}

function Index() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  // Click a column: ascending, then descending, then back to the normal order.
  const toggleSort = (key: SortKey) => {
    const next: Search = sort !== key ? { sort: key, dir: "asc" } : dir === "asc" ? { sort: key, dir: "desc" } : {};
    if (search.hide) next.hide = search.hide;
    navigate({ to: ".", search: next, replace: true });
  };
  // Columns each person unticks are hidden on their own screen only (kept in the URL).
  const hidden = parseHidden(search.hide);
  const show = (key: SortKey) => !hidden.includes(key);
  const toggleColumn = (key: SortKey) => {
    const hide = SORT_KEYS.filter((k) => (k === key ? show(k) : !show(k))).join(",");
    const next: Search = {};
    if (search.sort) { next.sort = search.sort; next.dir = search.dir ?? "asc"; }
    if (hide) next.hide = hide;
    navigate({ to: ".", search: next, replace: true });
  };
  const [students, setStudents] = useState<Student[]>([]);
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  const [scores, setScores] = useState<Record<string, Score | null | undefined>>({});
  const [fails, setFails] = useState<Record<string, string | undefined>>({});
  const [teacher, setTeacher] = useState(false);
  // Column sorting is the visitors' automatic order: off with the lock open, and off for everyone once a manual order exists.
  const sortable = columnSortAllowed(teacher, students);
  const sort = sortable ? search.sort : undefined;
  const dir = search.dir;
  const [form, setForm] = useState({ name: "", last: "", repo: "", date: DATES[0] as string });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<string>(ALL_DATES);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const refresh = async () => {
    const { data } = await supabase.from("students").select("*").order("created_at");
    if (!data) return;
    setStudents(data.map((r) => ({ id: r.id, name: r.name, last: r.last, repo: r.repo, date: r.date, position: r.position })));
    const ov: Record<string, Override> = {};
    data.forEach((r) => { ov[r.id] = { percent: r.percent ?? undefined, review: r.review ?? undefined, date: r.override_date ?? undefined, approved: r.approved }; });
    setOverrides(ov);
  };

  useEffect(() => {
    refresh();
    setTeacher(sessionStorage.getItem("pdl-teacher") === "1");
  }, []);

  const pin = () => sessionStorage.getItem("pdl-pin") ?? "";
  const tUpdate = (id: string, patch: Record<string, unknown>) =>
    teacherUpdate({ data: { pin: pin(), id, patch: patch as never } }).catch((e) => { window.alert("No se pudo guardar: " + e.message); refresh(); });

  useEffect(() => {
    students.forEach((s) => {
      if (scores[s.repo] !== undefined) return;
      fetchScore(s.repo).then((r) => {
        setScores((p) => ({ ...p, [s.repo]: r.score }));
        setFails((p) => ({ ...p, [s.repo]: r.fail }));
      });
    });
  }, [students]); // eslint-disable-line react-hooks/exhaustive-deps

  const setOv = (id: string, patch: Override) => {
    const next = { ...overrides, [id]: { ...overrides[id], ...patch } };
    setOverrides(next);
    const db: Record<string, unknown> = {};
    if ("percent" in patch) db["percent"] = patch.percent ?? null;
    if ("review" in patch) db["review"] = patch.review ?? null;
    if ("date" in patch) db["override_date"] = patch.date ?? null;
    if ("approved" in patch) db["approved"] = !!patch.approved;
    tUpdate(id, db);
  };

  const ordered = useMemo(() => orderRows(students.map((s) => {
    const o = overrides[s.id] ?? {};
    const sc = scores[s.repo];
    return { s, o, sc, position: s.position, student: `${s.name} ${s.last}`, repo: s.repo, approved: !!o.approved, percent: o.percent ?? sc?.percent, review: o.review ?? sc?.review, date: o.date ?? s.date };
  })), [students, overrides, scores]);
  const rows = useMemo(() => {
    const visible = filterByDate(ordered, filter);
    return sort ? sortRows(visible, sort, dir ?? "asc") : visible;
  }, [ordered, filter, sort, dir]);

  const saveOrder = (ids: string[]) => {
    setStudents((prev) => prev.map((x) => { const i = ids.indexOf(x.id); return { ...x, position: i < 0 ? null : i }; }));
    teacherReorder({ data: { pin: pin(), ids } }).catch((e) => { window.alert("No se pudo guardar el orden: " + e.message); refresh(); });
  };
  const reorder = (id: string, targetId: string) => {
    if (id !== targetId) saveOrder(moveId(ordered.map((r) => r.s.id), id, targetId));
  };

  const updateStudent = (id: string, patch: Partial<Student>) => {
    const next = students.map((x) => (x.id === id ? { ...x, ...patch } : x));
    setStudents(next); tUpdate(id, patch);
  };
  const removeStudent = (id: string) => {
    if (!window.confirm("¿Eliminar esta fila?")) return;
    const next = students.filter((x) => x.id !== id);
    setStudents(next);
    const ov = { ...overrides }; delete ov[id]; setOverrides(ov);
    teacherDelete({ data: { pin: pin(), id } }).catch((e) => { window.alert("No se pudo eliminar: " + e.message); refresh(); });
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError("");
    const repo = form.repo.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\/$/, "");
    if (!form.name.trim() || !form.last.trim()) return setError("Completá nombre y apellido.");
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return setError("Formato inválido. Usá usuario/repo.");
    setBusy(true);
    try {
      const r = await fetch(`https://api.github.com/repos/${repo}`);
      if (!r.ok) { setError(r.status === 404 ? "El repositorio no existe o es privado." : `GitHub respondió ${r.status}.`); return; }
    } catch { setError("No se pudo contactar a GitHub."); return; } finally { setBusy(false); }
    const { error: insErr } = await supabase.from("students").insert({ name: form.name.trim(), last: form.last.trim(), repo, date: form.date });
    if (insErr) { setError("No se pudo guardar el registro."); return; }
    await refresh();
    setForm({ name: "", last: "", repo: "", date: DATES[0] });
  }

  function toggleLock() {
    if (teacher) { setTeacher(false); sessionStorage.removeItem("pdl-teacher"); sessionStorage.removeItem("pdl-pin"); return; }
    const pin = window.prompt("PIN docente");
    if (pin === PIN) { setTeacher(true); sessionStorage.setItem("pdl-teacher", "1"); sessionStorage.setItem("pdl-pin", pin); }
    else if (pin !== null) window.alert("PIN incorrecto");
  }

  const input = "h-9 rounded-sm border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring";

  return (
    <main className="min-h-screen">
      <header className="bg-ub text-ub-foreground">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <div className="flex items-center gap-4">
            <span className="flex size-12 items-center justify-center border-2 border-ub-foreground text-xl font-extrabold tracking-tight">PDL</span>
            <h1 className="text-xl font-bold uppercase leading-tight tracking-wide">
              Prácticas de<br />Laboratorio
            </h1>
          </div>
          <button onClick={toggleLock} aria-label={teacher ? "Salir de modo docente" : "Modo docente"}
            className="rounded-sm p-2 text-xl hover:bg-white/10">{teacher ? "🔓" : "🔒"}</button>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-10">
      <form onSubmit={submit} className="mb-10 grid gap-3 rounded-sm border p-4 sm:grid-cols-[1fr_1fr_1.4fr_auto_auto]">
        <input className={input} placeholder="Nombre" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className={input} placeholder="Apellido" value={form.last} onChange={(e) => setForm({ ...form, last: e.target.value })} />
        <input className={input} placeholder="usuario/repo" value={form.repo} onChange={(e) => setForm({ ...form, repo: e.target.value })} />
        <select className={input} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })}>
          {DATES.map((d) => <option key={d}>{d}</option>)}
        </select>
        <button disabled={busy} className="h-9 rounded-sm bg-primary px-4 text-sm font-bold uppercase tracking-wide text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
          {busy ? "Validando…" : "Registrar"}
        </button>
        {error && <p className="text-sm text-destructive sm:col-span-5">{error}</p>}
      </form>

      <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-3 min-[860px]:flex-nowrap">
        <label className="flex shrink-0 items-center gap-2 whitespace-nowrap text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Filtrar por fecha
          <select className={input} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option>{ALL_DATES}</option>
            {DATES.map((d) => <option key={d}>{d}</option>)}
          </select>
        </label>
        <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
          {rows.length} {rows.length === 1 ? "alumno" : "alumnos"}
        </span>
        <fieldset className="ml-auto flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground min-[860px]:flex-nowrap">
          <legend className="float-left mr-2 font-bold uppercase tracking-wider">Columnas</legend>
          {COLUMNS.map((c) => (
            <label key={c.key} className="flex items-center gap-1 whitespace-nowrap">
              <input type="checkbox" className="size-3.5 accent-primary" checked={show(c.key)} onChange={() => toggleColumn(c.key)} />
              {c.label}
            </label>
          ))}
        </fieldset>
      </div>

      <div className="overflow-x-auto rounded-sm border">
        <table className="w-full text-sm">
          <thead className="bg-ub text-left text-xs font-bold uppercase tracking-wider text-ub-foreground">
            <tr>
              <th className="p-3">#</th>
              {COLUMNS.filter((c) => show(c.key)).map((c) => (
                <th key={c.key} className="p-0" aria-sort={sort === c.key ? (dir === "desc" ? "descending" : "ascending") : "none"}>
                  {!sortable ? <span className="block whitespace-nowrap p-3">{c.label}</span> : (
                    <button type="button" onClick={() => toggleSort(c.key)} title="Ordenar por esta columna"
                      className="flex w-full items-center gap-1 whitespace-nowrap p-3 text-left font-bold uppercase tracking-wider hover:bg-white/10">
                      {c.label}
                      <span aria-hidden className={sort === c.key ? "" : "opacity-40"}>{sort === c.key ? (dir === "desc" ? "▼" : "▲") : "↕"}</span>
                    </button>
                  )}
                </th>
              ))}
              {teacher && <th className="p-3" />}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-muted-foreground">Sin alumnos registrados.</td></tr>}
            {rows.map(({ s, o, sc, percent, review, date }, i) => (
              <tr key={s.id}
                className={`border-t ${dragId === s.id ? "opacity-40" : ""} ${overId === s.id && dragId !== s.id ? "bg-accent" : ""}`}
                onDragOver={(e) => { if (dragId) { e.preventDefault(); setOverId(s.id); } }}
                onDrop={(e) => { e.preventDefault(); if (dragId) reorder(dragId, s.id); setDragId(null); setOverId(null); }}>
                <td className="p-3 text-muted-foreground">
                  {teacher ? (
                    <div className="flex items-center gap-1 whitespace-nowrap">
                      <span draggable role="button" aria-label={`Arrastrar para reordenar a ${s.name} ${s.last}`} title="Arrastrar para reordenar"
                        className="cursor-grab select-none px-1 text-lg leading-none active:cursor-grabbing"
                        onDragStart={(e) => {
                          setDragId(s.id);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", s.id);
                          const tr = e.currentTarget.closest("tr");
                          if (tr) e.dataTransfer.setDragImage(tr, 10, 10);
                        }}
                        onDragEnd={() => { setDragId(null); setOverId(null); }}>⠿</span>
                      <span className="w-5 tabular-nums">{i + 1}</span>
                      <button type="button" aria-label={`Subir a ${s.name} ${s.last}`} disabled={i === 0} onClick={() => { const t = rows[i - 1]; if (t) reorder(s.id, t.s.id); }}
                        className="rounded-sm px-1 hover:bg-accent disabled:opacity-30">↑</button>
                      <button type="button" aria-label={`Bajar a ${s.name} ${s.last}`} disabled={i === rows.length - 1} onClick={() => { const t = rows[i + 1]; if (t) reorder(s.id, t.s.id); }}
                        className="rounded-sm px-1 hover:bg-accent disabled:opacity-30">↓</button>
                    </div>
                  ) : i + 1}
                </td>
                {show("student") && (
                <td className="p-3 font-medium">
                  {teacher ? (
                    <div className="flex gap-1">
                      <input className={`${input} w-24`} value={s.name} onChange={(e) => updateStudent(s.id, { name: e.target.value })} />
                      <input className={`${input} w-24`} value={s.last} onChange={(e) => updateStudent(s.id, { last: e.target.value })} />
                    </div>
                  ) : <>{s.name} {s.last}</>}
                </td>
                )}
                {show("repo") && (
                <td className="p-3">{teacher ? (
                  <input className={`${input} w-44`} defaultValue={s.repo} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== s.repo) updateStudent(s.id, { repo: v }); }} />
                ) : <a className="text-primary hover:underline" href={`https://github.com/${s.repo}`} target="_blank" rel="noreferrer">{s.repo}</a>}</td>
                )}
                {show("date") && (
                <td className="p-3">
                  {teacher ? (
                    <select className={input} value={date} onChange={(e) => setOv(s.id, { date: e.target.value })}>
                      {DATES.map((d) => <option key={d}>{d}</option>)}
                    </select>
                  ) : date}
                </td>
                )}
                {show("percent") && (
                <td className="p-3 min-w-44">
                  {percent === undefined ? (sc === null ? <span>— ⚠️</span> : <span className="text-muted-foreground">…</span>) : (
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full bg-primary transition-all" style={{ width: `${percent}%` }} />
                      </div>
                      {teacher ? (
                        <input type="number" min={0} max={100} className={`${input} w-16 px-1`} value={percent}
                          onChange={(e) => setOv(s.id, { percent: Math.max(0, Math.min(100, Number(e.target.value))) })} />
                      ) : <span className="w-10 text-right tabular-nums">{percent}%</span>}
                    </div>
                  )}
                  {teacher && percent === undefined && sc === null && (
                    <input type="number" placeholder="%" className={`${input} mt-1 w-16 px-1`} onChange={(e) => setOv(s.id, { percent: Number(e.target.value) })} />
                  )}
                </td>
                )}
                {show("review") && (
                <td className="p-3 text-muted-foreground">
                  {teacher ? (
                    <input className={`${input} w-full`} value={review ?? ""} onChange={(e) => setOv(s.id, { review: e.target.value })} />
                  ) : (review ?? (sc === null ? `— ⚠️ ${fails[s.repo] ?? ""}` : "…"))}
                </td>
                )}
                {show("approved") && (
                <td className="p-3 text-center">
                  {teacher ? (
                    <input type="checkbox" aria-label="Rinde" className="size-4 accent-primary" checked={!!o.approved} onChange={(e) => setOv(s.id, { approved: e.target.checked })} />
                  ) : (
                    <span aria-label="Rinde" className={o.approved ? "font-bold text-primary" : "text-muted-foreground"}>{o.approved ? "✓" : "?"}</span>
                  )}
                </td>
                )}
                {teacher && (
                  <td className="p-3 text-center">
                    <button aria-label="Eliminar fila" onClick={() => removeStudent(s.id)} className="rounded-md px-2 py-1 text-destructive hover:bg-accent">✕</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </div>
    </main>
  );
}
