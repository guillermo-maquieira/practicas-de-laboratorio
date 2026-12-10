import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const PIN = "8954";
const patch = z.object({
  name: z.string().max(100).optional(),
  last: z.string().max(100).optional(),
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/).optional(),
  percent: z.number().int().min(0).max(100).nullable().optional(),
  review: z.string().max(500).nullable().optional(),
  override_date: z.string().max(20).nullable().optional(),
  approved: z.boolean().optional(),
});

export const teacherUpdate = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ pin: z.string(), id: z.string().uuid(), patch }).parse(d))
  .handler(async ({ data }) => {
    if (data.pin !== PIN) throw new Error("PIN incorrecto");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("students").update(Object.fromEntries(Object.entries(data.patch).filter(([, v]) => v !== undefined)) as never).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const teacherDelete = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ pin: z.string(), id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    if (data.pin !== PIN) throw new Error("PIN incorrecto");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("students").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Saves the manual row order; an empty list clears it (back to highest % first). */
export const teacherReorder = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ pin: z.string(), ids: z.array(z.string().uuid()).max(1000) }).parse(d))
  .handler(async ({ data }) => {
    if (data.pin !== PIN) throw new Error("PIN incorrecto");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const cleared = await supabaseAdmin.from("students").update({ position: null }).not("id", "is", null);
    if (cleared.error) throw new Error(cleared.error.message);
    const results = await Promise.all(data.ids.map((id, i) => supabaseAdmin.from("students").update({ position: i }).eq("id", id)));
    const failed = results.find((r) => r.error);
    if (failed?.error) throw new Error(failed.error.message);
    return { ok: true };
  });
