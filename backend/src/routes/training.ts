import { Router } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../services/prisma";
import { BadRequest, date as parseDate, num, oneOf, text } from "../services/validate";
import {
  arrange, Block, blocksOf, dateIn, dayOf, describe, hasLog, inOrder, int, mondayOf, PlanSettings, readBlocks, readDays, readLog, readSettings,
  readTargets, weekOf,
} from "../services/training";

/** The training log: plans, the workouts in them, and their sessions. Changes answer with the whole plan, worked out anew. */
const router = Router();

const LONG = { optional: true, max: 5000 };
const NAME = { max: 80 };
const json = (v: unknown) => v as Prisma.InputJsonValue;

function day(v: unknown, field: string): Date {
  const d = parseDate(v, field)!;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || dayOf(d) !== v) throw new BadRequest(`${field} must be a real day, written YYYY-MM-DD`);
  return d;
}
/** The user's own today, sent along because the server may be in another timezone. */
const todayOf = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : dayOf(new Date()));

const PARTS = { workouts: true, sessions: true } as const;
const findPlan = async (userId: string, id: string) => {
  const plan = await prisma.trainingPlan.findFirst({ where: { id, userId }, include: PARTS });
  if (!plan) throw new NotFound("Plan not found");
  return plan;
};
class NotFound extends Error {
  status = 404;
}

async function show(userId: string, id: string, today: string) {
  const plan = await findPlan(userId, id);
  const weights = await prisma.fitnessEntry.findMany({
    where: { userId, type: "WEIGHT", unit: "kg", validatedAt: { not: null } },
    orderBy: { date: "asc" },
    select: { date: true, value: true },
  });
  return describe(plan, plan.workouts, plan.sessions, weights, today);
}

async function ownGoal(userId: string, v: unknown) {
  const id = text(v, "goalId", { optional: true });
  if (id && !(await prisma.goal.count({ where: { id, userId } }))) throw new BadRequest("goalId: not found");
  return id;
}

const kcalOf = (v: unknown) => (num(v, "Extra calories", { optional: true }) === null ? null : int(v, "Extra calories", 0, 10_000));

// ─── Plans ───────────────────────────────────────────────────────────────────

router.get("/plans", async (req, res) => {
  const plans = await prisma.trainingPlan.findMany({
    where: { userId: req.userId! },
    orderBy: [{ status: "asc" }, { startDate: "desc" }, { createdAt: "desc" }],
    select: { id: true, title: true, startDate: true, weeks: true, status: true },
  });
  res.json(plans.map((p) => ({ ...p, startDate: dayOf(p.startDate) })));
});

router.get("/plans/:id", async (req, res) => {
  res.json(await show(req.userId!, req.params.id, todayOf(req.query.today)));
});

/**
 * Creates a plan with everything in it. Each workout is laid out on its `days` in every week, unless it lists its own
 * `sessions` ({ week, day: 0-6 or null, name, note, targets }).
 */
router.post("/plans", async (req, res) => {
  const userId = req.userId!;
  const b = req.body ?? {};
  const weeks = int(b.weeks, "weeks", 1, 60);
  const startDate = mondayOf(day(b.startDate, "startDate"));
  if (b.workouts !== undefined && !Array.isArray(b.workouts)) throw new BadRequest("workouts must be a list");
  const workouts = ((b.workouts ?? []) as Record<string, unknown>[]).slice(0, 30).map((w, position) => {
    const blocks = readBlocks(w.blocks ?? []);
    const days = readDays(w.days ?? []);
    if (w.sessions !== undefined && !Array.isArray(w.sessions)) throw new BadRequest("sessions must be a list");
    const sessions = w.sessions
      ? (w.sessions as Record<string, unknown>[]).slice(0, 500).map((s) => {
          const week = int(s.week, "week", 1, weeks);
          return {
            week,
            date: s.day === null || s.day === undefined ? null : dateIn(startDate, week, int(s.day, "day", 0, 6)),
            name: text(s.name, "name", { optional: true, ...NAME }),
            note: text(s.note, "note", LONG),
            targets: json(readTargets(s.targets, blocks)),
          };
        })
      : layOut(startDate, days, 1, weeks);
    return { id: crypto.randomUUID(), name: text(w.name, "name", NAME)!, hard: w.hard === true, days, kcal: kcalOf(w.kcal), blocks, position, sessions };
  });
  const settings = readSettings(b.settings, weeks);
  const title = text(b.title, "title", { max: 120 })!;
  const goalId = await ownGoal(userId, b.goalId);
  const plan = await prisma.$transaction(async (tx) => {
    const p = await tx.trainingPlan.create({ data: { userId, title, startDate, weeks, goalId, settings: json(settings) } });
    await tx.trainingWorkout.createMany({ data: workouts.map(({ sessions: _, blocks, ...w }) => ({ ...w, blocks: json(blocks), planId: p.id, userId })) });
    await tx.trainingSession.createMany({ data: workouts.flatMap((w) => w.sessions.map((s) => ({ ...s, workoutId: w.id, planId: p.id, userId }))) });
    return p;
  });
  res.status(201).json(await show(userId, plan.id, todayOf(b.today)));
});

const layOut = (start: Date, days: number[], from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i).flatMap((week) => days.map((d) => ({ week, date: dateIn(start, week, d) })));

/** Changes only what is sent. Moving the start moves the sessions not done yet; fewer or more weeks removes or adds sessions. */
router.patch("/plans/:id", async (req, res) => {
  const userId = req.userId!;
  const plan = await findPlan(userId, req.params.id);
  const b = req.body ?? {};
  const weeks = b.weeks === undefined ? plan.weeks : int(b.weeks, "weeks", 1, 60);
  const start = b.startDate === undefined ? plan.startDate : mondayOf(day(b.startDate, "startDate"));
  const logged = plan.sessions.filter((s) => s.doneAt || hasLog(s.log));
  if (start.getTime() !== plan.startDate.getTime() && logged.length) throw new BadRequest("Sessions are already logged, so the start can't move. Move single sessions instead");
  if (logged.some((s) => s.week > weeks)) throw new BadRequest(`Week ${Math.max(...logged.map((s) => s.week))} has logged sessions, so the plan can't end before it`);
  const goalId = b.goalId === undefined ? undefined : await ownGoal(userId, b.goalId);
  const settings = { ...(plan.settings as PlanSettings), ...(b.settings ? readSettings({ ...(plan.settings as object), ...b.settings }, weeks) : {}) };
  if (b.settings && "pace" in b.settings && !b.settings.pace) settings.pace = null;
  if (b.settings && "food" in b.settings && !b.settings.food) settings.food = null;
  await prisma.$transaction(async (tx) => {
    await tx.trainingPlan.update({
      where: { id: plan.id },
      data: {
        ...(b.title !== undefined ? { title: text(b.title, "title", { max: 120 })! } : {}),
        ...(b.status !== undefined ? { status: oneOf(b.status, "status", ["ACTIVE", "DONE"] as const)! } : {}),
        ...(goalId !== undefined ? { goalId } : {}),
        startDate: start,
        weeks,
        settings: json(settings),
      },
    });
    const shift = start.getTime() - plan.startDate.getTime();
    if (shift) for (const s of plan.sessions) if (s.date) await tx.trainingSession.update({ where: { id: s.id }, data: { date: new Date(s.date.getTime() + shift) } });
    if (weeks < plan.weeks) await tx.trainingSession.deleteMany({ where: { planId: plan.id, week: { gt: weeks } } });
    if (weeks > plan.weeks) {
      await tx.trainingSession.createMany({
        data: plan.workouts.filter((w) => !w.archivedAt).flatMap((w) => layOut(start, w.days, plan.weeks + 1, weeks).map((s) => ({ ...s, workoutId: w.id, planId: plan.id, userId }))),
      });
    }
  });
  res.json(await show(userId, plan.id, todayOf(b.today)));
});

router.delete("/plans/:id", async (req, res) => {
  const { count } = await prisma.trainingPlan.deleteMany({ where: { id: req.params.id, userId: req.userId! } });
  if (!count) return res.status(404).json({ error: "Plan not found" });
  res.status(204).send();
});

/** One week's notes and marks: { label, light, note }. Only the fields sent change. */
router.patch("/plans/:id/weeks/:week", async (req, res) => {
  const userId = req.userId!;
  const plan = await findPlan(userId, req.params.id);
  const week = int(req.params.week, "week", 1, plan.weeks);
  const settings = (plan.settings ?? {}) as PlanSettings;
  const { label, light, note } = req.body ?? {};
  const changed = { ...settings.weeks?.[week], ...(label !== undefined ? { label } : {}), ...(light !== undefined ? { light } : {}), ...(note !== undefined ? { note } : {}) };
  const next = readSettings({ ...settings, weeks: { ...settings.weeks, [week]: changed } }, plan.weeks);
  await prisma.trainingPlan.update({ where: { id: plan.id }, data: { settings: json(next) } });
  res.json(await show(userId, plan.id, todayOf(req.body?.today)));
});

/** Fits a week's open sessions into the days that are free, or back on their usual days when `free` is null. */
router.post("/plans/:id/weeks/:week/arrange", async (req, res) => {
  const userId = req.userId!;
  const plan = await findPlan(userId, req.params.id);
  const week = int(req.params.week, "week", 1, plan.weeks);
  const today = todayOf(req.body?.today);
  const free = req.body?.free === null || req.body?.free === undefined ? null : readDays(req.body.free);
  const monday = dateIn(plan.startDate, week, 0);
  const past = (d: number) => dayOf(dateIn(plan.startDate, week, d)) < today;
  // A week that is over can still be put right; in the current one, nothing moves to a day that has passed.
  const over = past(6);
  const seen = new Map<string, number>();
  const list = inOrder(plan.sessions.filter((s) => s.week === week)).map((s) => {
    const workout = plan.workouts.find((w) => w.id === s.workoutId);
    const at = s.date ? Math.round((s.date.getTime() - monday.getTime()) / 86_400_000) : null;
    const nth = seen.get(s.workoutId ?? s.id) ?? 0;
    seen.set(s.workoutId ?? s.id, nth + 1);
    const usual = workout?.days[nth] ?? at ?? 0;
    return {
      id: s.id, day: at, usual, hard: workout?.hard ?? true, strength: blocksOf(s, workout).some((b) => b.type === "sets"),
      // A one-off was put on its day on purpose.
      fixed: !!s.doneAt || !workout || (!over && at !== null && past(at)),
    };
  });
  const days = free === null
    ? new Map(list.map((s) => [s.id, s.fixed ? s.day : s.usual]))
    : arrange(list, free.filter((d) => over || !past(d)));
  const settings = (plan.settings ?? {}) as PlanSettings;
  const { free: _, ...rest } = settings.weeks?.[week] ?? {};
  const next = readSettings({ ...settings, weeks: { ...settings.weeks, [week]: free && free.length < 7 ? { ...rest, free } : rest } }, plan.weeks);
  await prisma.$transaction([
    prisma.trainingPlan.update({ where: { id: plan.id }, data: { settings: json(next) } }),
    ...list
      .filter((s) => days.get(s.id) !== s.day)
      .map((s) => prisma.trainingSession.update({ where: { id: s.id }, data: { date: days.get(s.id) == null ? null : dateIn(plan.startDate, week, days.get(s.id)!) } })),
  ]);
  res.json(await show(userId, plan.id, today));
});

// ─── Workouts ────────────────────────────────────────────────────────────────

router.post("/plans/:id/workouts", async (req, res) => {
  const userId = req.userId!;
  const plan = await findPlan(userId, req.params.id);
  const b = req.body ?? {};
  const today = todayOf(b.today);
  const days = readDays(b.days ?? []);
  const workout = {
    id: crypto.randomUUID(), name: text(b.name, "name", NAME)!, hard: b.hard === true, days, kcal: kcalOf(b.kcal), blocks: json(readBlocks(b.blocks ?? [])),
    position: plan.workouts.length, planId: plan.id, userId,
  };
  await prisma.$transaction([
    prisma.trainingWorkout.create({ data: workout }),
    prisma.trainingSession.createMany({
      data: layOut(plan.startDate, days, 1, plan.weeks).filter((s) => dayOf(s.date) >= today).map((s) => ({ ...s, workoutId: workout.id, planId: plan.id, userId })),
    }),
  ]);
  res.status(201).json(await show(userId, plan.id, today));
});

/** Changes only what is sent. New `days` re-lay this workout's open sessions from today on, which keep their own targets. */
router.patch("/workouts/:id", async (req, res) => {
  const userId = req.userId!;
  const workout = await prisma.trainingWorkout.findFirst({ where: { id: req.params.id, userId }, include: { sessions: true, plan: true } });
  if (!workout) return res.status(404).json({ error: "Workout not found" });
  const b = req.body ?? {};
  const today = todayOf(b.today);
  const days = b.days === undefined ? workout.days : readDays(b.days);
  let blocks = workout.blocks as unknown as Block[];
  if (b.blocks !== undefined) {
    const next = readBlocks(b.blocks);
    // What was logged stays readable after its part is taken out.
    const gone = blocks.filter((old) => !next.some((n) => n.id === old.id) && workout.sessions.some((s) => (s.log as Record<string, unknown>)[old.id]));
    blocks = [...next, ...gone.map((g) => ({ ...g, archived: true }))];
  }
  const work: Prisma.PrismaPromise<unknown>[] = [
    prisma.trainingWorkout.update({
      where: { id: workout.id },
      data: {
        ...(b.name !== undefined ? { name: text(b.name, "name", NAME)! } : {}),
        ...(b.hard !== undefined ? { hard: b.hard === true } : {}),
        ...(b.kcal !== undefined ? { kcal: kcalOf(b.kcal) } : {}),
        days,
        blocks: json(blocks),
      },
    }),
  ];
  if (days.join() !== workout.days.join()) {
    const { startDate, weeks } = workout.plan;
    for (let week = 1; week <= weeks; week++) {
      const mine = inOrder(workout.sessions.filter((s) => s.week === week));
      const kept = mine.filter((s) => s.doneAt || hasLog(s.log) || (s.date && dayOf(s.date) < today));
      const open = mine.filter((s) => !kept.includes(s));
      const dates = days.map((d) => dateIn(startDate, week, d)).filter((d) => dayOf(d) >= today && !kept.some((s) => s.date && dayOf(s.date) === dayOf(d)));
      dates.slice(0, Math.max(0, days.length - kept.length)).forEach((date, i) => {
        if (open[i]) work.push(prisma.trainingSession.update({ where: { id: open[i].id }, data: { date } }));
        else work.push(prisma.trainingSession.create({ data: { week, date, workoutId: workout.id, planId: workout.planId, userId } }));
      });
      for (const s of open.slice(Math.min(dates.length, Math.max(0, days.length - kept.length)))) work.push(prisma.trainingSession.delete({ where: { id: s.id } }));
    }
  }
  await prisma.$transaction(work);
  res.json(await show(userId, workout.planId, today));
});

/** Takes a workout out of the plan. Sessions already logged stay; the rest go. */
router.delete("/workouts/:id", async (req, res) => {
  const userId = req.userId!;
  const workout = await prisma.trainingWorkout.findFirst({ where: { id: req.params.id, userId }, include: { sessions: true } });
  if (!workout) return res.status(404).json({ error: "Workout not found" });
  const kept = workout.sessions.filter((s) => s.doneAt || hasLog(s.log)).map((s) => s.id);
  await prisma.$transaction([
    prisma.trainingSession.deleteMany({ where: { workoutId: workout.id, id: { notIn: kept } } }),
    kept.length
      ? prisma.trainingWorkout.update({ where: { id: workout.id }, data: { archivedAt: new Date(), days: [] } })
      : prisma.trainingWorkout.delete({ where: { id: workout.id } }),
  ]);
  res.json(await show(userId, workout.planId, todayOf(req.query.today)));
});

// ─── Sessions ────────────────────────────────────────────────────────────────

/** The sessions planned between two days, in every active plan: for the planner's Today and Plan pages. */
router.get("/sessions", async (req, res) => {
  const userId = req.userId!;
  const from = dayOf(day(req.query.from, "from"));
  const to = dayOf(day(req.query.to, "to"));
  const plans = await prisma.trainingPlan.findMany({
    where: { userId, status: "ACTIVE", sessions: { some: { date: { gte: new Date(from), lte: new Date(to) } } } },
    include: PARTS,
    orderBy: { startDate: "asc" },
  });
  res.json(
    plans.flatMap((p) =>
      describe(p, p.workouts, p.sessions, [], todayOf(req.query.today))
        .sessions.filter((s) => s.date && s.date >= from && s.date <= to)
        .map(({ id, date, name, summary, done }) => ({ id, planId: p.id, date, name, summary, done }))
    )
  );
});

/** Adds one session: of a workout, or something on its own (a match, a day of skiing) with a time and an effort to log. */
router.post("/plans/:id/sessions", async (req, res) => {
  const userId = req.userId!;
  const plan = await findPlan(userId, req.params.id);
  const b = req.body ?? {};
  const date = day(b.date, "date");
  const workout = b.workoutId ? plan.workouts.find((w) => w.id === b.workoutId && !w.archivedAt) : null;
  if (b.workoutId && !workout) throw new BadRequest("workoutId: not found");
  const blocks = workout ? undefined : readBlocks(b.blocks ?? [
    { type: "time", name: "Time" },
    { type: "number", name: "Effort", unit: "of 10" },
  ]);
  const session = await prisma.trainingSession.create({
    data: {
      userId, planId: plan.id, workoutId: workout?.id ?? null, week: weekIn(plan, date), date,
      name: workout ? text(b.name, "name", { optional: true, ...NAME }) : text(b.name, "name", NAME)!,
      note: text(b.note, "note", LONG),
      ...(blocks ? { blocks: json(blocks) } : {}),
    },
  });
  res.status(201).json({ ...(await show(userId, plan.id, todayOf(b.today))), added: session.id });
});

function weekIn(plan: { startDate: Date; weeks: number }, date: Date) {
  const week = weekOf(plan.startDate, date);
  if (week < 1 || week > plan.weeks) throw new BadRequest(`That day is outside the plan, which runs from ${dayOf(plan.startDate)} to ${dayOf(dateIn(plan.startDate, plan.weeks, 6))}`);
  return week;
}

/** Changes only what is sent; date null skips it that week. Logging something for the first time marks it done. */
router.patch("/sessions/:id", async (req, res) => {
  const userId = req.userId!;
  const s = await prisma.trainingSession.findFirst({ where: { id: req.params.id, userId }, include: { workout: true, plan: true } });
  if (!s) return res.status(404).json({ error: "Session not found" });
  const b = req.body ?? {};
  const blocks = blocksOf(s, s.workout);
  const log = b.log === undefined ? undefined : readLog(b.log, blocks);
  const done = b.done === undefined ? (log && hasLog(log) && !hasLog(s.log) ? true : undefined) : b.done === true;
  const date = b.date === undefined ? undefined : b.date === null ? null : day(b.date, "date");
  await prisma.trainingSession.update({
    where: { id: s.id },
    data: {
      ...(date !== undefined ? { date, ...(date ? { week: weekIn(s.plan, date) } : {}) } : {}),
      ...(b.name !== undefined ? { name: text(b.name, "name", { optional: !!s.workoutId, ...NAME }) } : {}),
      ...(b.note !== undefined ? { note: text(b.note, "note", LONG) } : {}),
      ...(b.comment !== undefined ? { comment: text(b.comment, "comment", LONG) } : {}),
      ...(b.targets !== undefined ? { targets: json(readTargets({ ...(s.targets as object), ...b.targets }, blocks)) } : {}),
      ...(log !== undefined ? { log: json(log) } : {}),
      ...(done !== undefined ? { doneAt: done ? s.doneAt ?? new Date() : null } : {}),
    },
  });
  res.json(await show(userId, s.planId, todayOf(b.today)));
});

router.delete("/sessions/:id", async (req, res) => {
  const userId = req.userId!;
  const s = await prisma.trainingSession.findFirst({ where: { id: req.params.id, userId } });
  if (!s) return res.status(404).json({ error: "Session not found" });
  await prisma.trainingSession.delete({ where: { id: s.id } });
  res.json(await show(userId, s.planId, todayOf(req.query.today)));
});

export default router;
