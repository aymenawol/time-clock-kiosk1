"use server";

import { z } from "zod";
import { action, check } from "@/lib/actions";
import { RADIO_CONTEXTS } from "@/lib/break-names";

/** Start a rest or meal break on the caller's active shift (RPC validates). */
export const startBreak = action(
  { schema: z.object({ kind: z.enum(["rest", "quick", "meal"]) }), capability: "shiftCard" },
  async ({ kind }, ctx) => {
    check(await ctx.supabase.rpc("start_break", { p_kind: kind }));
  },
);

export const endBreak = action({ schema: z.object({}), capability: "shiftCard" }, async (_input, ctx) => {
  check(await ctx.supabase.rpc("end_break"));
});

/**
 * Set the driver's radio status, optionally saying where they are coming from
 * ("10-8 from first break"). The RPC may change the vehicle status, ends the
 * break on a "10-8 from ... break", and notifies admins, dispatchers and
 * supervisors.
 */
export const setRadioStatus = action(
  {
    schema: z.object({ code: z.string().trim().min(1).max(12), context: z.enum(RADIO_CONTEXTS).optional() }),
    capability: "driving",
  },
  async ({ code, context }, ctx) => {
    const res = check(await ctx.supabase.rpc("set_radio_status", { p_code: code, p_context: context }));
    return res as { code: string; label: string; vehicle_status: string | null; ended_break: boolean; started_break?: boolean };
  },
);
