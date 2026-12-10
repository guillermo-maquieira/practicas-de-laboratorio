<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->
# AGENTS
- Students live in the Lovable Cloud `students` table: anyone may read/insert, teacher edits/deletes go through PIN-checked server functions in src/lib/teacher.functions.ts (why: shared data across browsers without user accounts).
- Keep registration, teacher date editing, and date filtering on the shared DATES list in src/lib/pdl.ts so available dates stay consistent.
- Repo scoring lives in computeScore (src/lib/pdl.ts): code points come from source-file bytes in the tree, never the repo's total size, and a failed GitHub answer is never scored as an empty repo (why: media files inflated grades and rate limits produced false low scores).
- Default table order is orderRows in src/lib/pdl.ts (highest % first); there is no manual order, and the `students.position` column is deprecated and unused (why: the user removed drag-and-drop reordering as too complicated).
- Column sorting (URL `sort`, `dir`, via sortRows) is a per-viewer view, available with the lock open or closed, and is never stored (why: sorting must not change what others see).
- Hidden columns are a per-viewer view kept in the URL (`hide`, parsed by parseHidden in src/lib/pdl.ts), never stored in the database (why: one person's column choice must not change what others see).
