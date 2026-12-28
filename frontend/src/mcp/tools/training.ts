import { z } from "zod";
import { api } from "../client";

const day = (what: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe(`${what} (YYYY-MM-DD)`);
const weekday = z.number().int().min(0).max(6);

const block = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("sets"),
    name: z.string().describe("The exercise"),
    sets: z.number().int(),
    min: z.number().int().describe("Lowest reps: where the reps restart after the weight goes up"),
    max: z.number().int().describe("Highest reps: reached in every set, the weight goes up"),
    repStep: z.number().int().default(1),
    weightStep: z.number().default(2.5).describe("kg added each time"),
    start: z.number().optional().describe("Starting weight in kg; without it, the first one logged"),
    bodyweight: z.boolean().optional().describe("The weight is on top of body weight (pull-ups, dips)"),
    hint: z.string().optional().describe("Rest or a cue, in a few words"),
  }),
  z.object({
    type: z.literal("number"),
    name: z.string().describe("Such as Distance, Average heart rate, Effort, Laps"),
    unit: z.string().optional().describe("Such as km, bpm, of 10"),
    target: z.number().optional(),
    step: z.number().optional().describe("Added to the target each week"),
    total: z.boolean().optional().describe("true when it adds up over a week, like distance"),
  }),
  z.object({ type: z.literal("time"), name: z.string().default("Time"), target: z.number().optional().describe("Seconds") }),
]);

/** The training log: like tasks, it is the user's own plan, so writes apply directly. */
export const trainingTools = [
  {
    name: "get_training_plans",
    description: "The user's training plans. Use get_training_plan with an ID for the workouts, targets and results.",
    inputSchema: z.object({}),
    handler: async () => api("/training/plans"),
  },
  {
    name: "get_training_plan",
    description:
      "One training plan: its workouts and their parts, and every session with its day, targets and what was logged. " +
      "Give fromWeek and toWeek to get only those weeks' sessions.",
    inputSchema: z.object({
      planId: z.string(),
      today: day("Today in the user's own timezone"),
      fromWeek: z.number().int().optional(),
      toWeek: z.number().int().optional(),
    }),
    handler: async ({ planId, today, fromWeek = 1, toWeek = Infinity }: { planId: string; today: string; fromWeek?: number; toWeek?: number }) => {
      const plan = (await api(`/training/plans/${encodeURIComponent(planId)}?today=${today}`)) as { sessions: { week: number }[] };
      return { ...plan, sessions: plan.sessions.filter((s) => s.week >= fromWeek && s.week <= toWeek) };
    },
  },
  {
    name: "create_training_plan",
    description:
      "Create a training plan. Each workout is a list of parts to do and log, and is laid out on its usual days in every week. " +
      "When weeks differ, give the workout its own sessions instead, with a note and targets for each.",
    inputSchema: z.object({
      title: z.string(),
      startDate: day("A day in the first week"),
      weeks: z.number().int().min(1).max(60),
      goalId: z.string().optional(),
      workouts: z.array(
        z.object({
          name: z.string(),
          hard: z.boolean().optional().describe("Kept apart from other hard sessions when a week is rearranged"),
          days: z.array(weekday).describe("Usual days, 0 = Monday"),
          blocks: z.array(block),
          sessions: z
            .array(z.object({ week: z.number().int().min(1), day: weekday.nullable(), name: z.string().optional(), note: z.string().optional().describe("What to do") }))
            .optional(),
        })
      ),
    }),
    handler: async (data: Record<string, unknown>) => {
      const plan = (await api("/training/plans", { method: "POST", body: data })) as { id: string; title: string; sessions: unknown[] };
      return { id: plan.id, title: plan.title, sessions: plan.sessions.length };
    },
  },
  {
    name: "update_training_session",
    description:
      "Change or log one session (IDs from get_training_plan). Only the fields given change. `log` replaces the whole log: " +
      "by part ID, { kg, reps } for an exercise or { value } for a number (a time is in seconds), so include what is already logged.",
    inputSchema: z.object({
      sessionId: z.string(),
      date: day("The day to do it").nullable().optional().describe("The day to do it (YYYY-MM-DD); null skips it that week"),
      done: z.boolean().optional(),
      note: z.string().nullable().optional().describe("What to do"),
      comment: z.string().nullable().optional().describe("How it went, in the user's words"),
      log: z.record(z.string(), z.object({ kg: z.number().optional(), reps: z.array(z.number().int()).optional(), value: z.number().optional() })).optional(),
    }),
    handler: async ({ sessionId, ...data }: { sessionId: string } & Record<string, unknown>) => {
      const plan = (await api(`/training/sessions/${encodeURIComponent(sessionId)}`, { method: "PATCH", body: data })) as { sessions: { id: string }[] };
      return plan.sessions.find((s) => s.id === sessionId);
    },
  },
];
