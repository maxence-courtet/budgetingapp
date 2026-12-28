import { Router } from "express";
import { authMiddleware } from "../middleware/auth";
import prisma from "../services/prisma";
import { BadRequest, date as parseDate, num, oneOf, text, PROJECT_STATUSES } from "../services/validate";

/** The planner: areas of life, projects, and tasks with an optional day. */
const router = Router();
router.use(authMiddleware);

const DAY = 86_400_000;
const TITLE = { max: 300 };
const LONG = { optional: true, max: 5000 };

/** A calendar day as a UTC-midnight Date (what a @db.Date column holds). Only YYYY-MM-DD, so no timezone can shift it. */
function day(v: unknown, field: string, optional = true): Date | null {
  const d = parseDate(v, field, { optional });
  if (d && (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || d.toISOString().slice(0, 10) !== v)) {
    throw new BadRequest(`${field} must be a real day, written YYYY-MM-DD`);
  }
  return d;
}

function bool(v: unknown, field: string): boolean {
  if (typeof v !== "boolean") throw new BadRequest(`${field} must be true or false`);
  return v;
}

/** An id the user owns, or null. Checked so nobody can attach records to another user's. */
async function ownId(v: unknown, field: string, count: (id: string) => Promise<number>): Promise<string | null> {
  const id = text(v, field, { optional: true });
  if (id && !(await count(id))) throw new BadRequest(`${field}: not found`);
  return id;
}
const ownArea = (userId: string, v: unknown) => ownId(v, "areaId", (id) => prisma.area.count({ where: { id, userId } }));
const ownGoal = (userId: string, v: unknown) => ownId(v, "goalId", (id) => prisma.goal.count({ where: { id, userId } }));
const ownProject = (userId: string, v: unknown) => ownId(v, "projectId", (id) => prisma.project.count({ where: { id, userId } }));

// ─── Tasks ───────────────────────────────────────────────────────────────────

const TASK_LINKS = { goal: { select: { id: true, title: true } }, project: { select: { id: true, name: true } } };
type WithDay = { date: Date | null };
/** Days go out as YYYY-MM-DD, never as a timestamp a browser could shift. */
const out = <T extends WithDay>(t: T) => ({ ...t, date: t.date ? t.date.toISOString().slice(0, 10) : null });
/** Earliest day first and undated last, urgent before the rest, then oldest first. */
const ORDER = [{ date: { sort: "asc" as const, nulls: "last" as const } }, { urgent: "desc" as const }, { createdAt: "asc" as const }];

/**
 * Query: status=open|done|all (default open), from / to (planned day), goalId, projectId, inbox=true, q (title), limit.
 */
router.get("/tasks", async (req, res) => {
  const userId = req.userId!;
  const { goalId, projectId, q } = req.query;
  const status = oneOf(req.query.status, "status", ["open", "done", "all"] as const, { optional: true }) ?? "open";
  const from = day(req.query.from, "from");
  const to = day(req.query.to, "to");
  const limit = Math.min(1000, Math.max(1, Math.trunc(num(req.query.limit, "limit", { optional: true }) ?? 1000)));
  const tasks = await prisma.task.findMany({
    where: {
      userId,
      ...(status === "open" ? { completedAt: null } : status === "done" ? { completedAt: { not: null } } : {}),
      ...(from || to ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      ...(goalId ? { goalId: String(goalId) } : {}),
      ...(projectId ? { projectId: String(projectId) } : {}),
      ...(req.query.inbox === "true" ? { date: null, goalId: null, projectId: null } : {}),
      ...(q ? { title: { contains: String(q), mode: "insensitive" as const } } : {}),
    },
    include: TASK_LINKS,
    orderBy: status === "done" ? [{ completedAt: "desc" }] : ORDER,
    take: limit,
  });
  res.json(tasks.map(out));
});

/** One day at a glance. Query: date (the user's own today, YYYY-MM-DD). */
router.get("/day", async (req, res) => {
  const userId = req.userId!;
  const today = day(req.query.date, "date", false)!;
  const open = { userId, completedAt: null };
  const find = (where: object) => prisma.task.findMany({ where: { ...open, ...where }, include: TASK_LINKS, orderBy: ORDER });
  const [late, planned, nextSevenDays, urgentUndated, inboxCount] = await Promise.all([
    find({ date: { lt: today } }),
    find({ date: today }),
    find({ date: { gt: today, lte: new Date(today.getTime() + 7 * DAY) } }),
    find({ date: null, urgent: true }),
    prisma.task.count({ where: { ...open, date: null, goalId: null, projectId: null } }),
  ]);
  res.json({
    date: req.query.date,
    late: late.map(out),
    today: planned.map(out),
    nextSevenDays: nextSevenDays.map(out),
    urgentUndated: urgentUndated.map(out),
    inboxCount,
  });
});

router.post("/tasks", async (req, res) => {
  const userId = req.userId!;
  const b = req.body ?? {};
  const task = await prisma.task.create({
    data: {
      userId,
      title: text(b.title, "title", TITLE)!,
      note: text(b.note, "note", LONG),
      date: day(b.date, "date"),
      urgent: b.urgent === undefined ? false : bool(b.urgent, "urgent"),
      goalId: await ownGoal(userId, b.goalId),
      projectId: await ownProject(userId, b.projectId),
      source: b.source === "MCP" ? "MCP" : "MANUAL",
    },
    include: TASK_LINKS,
  });
  res.status(201).json(out(task));
});

/** Changes only the fields sent; null clears note, date, goalId or projectId. `done` completes or reopens. */
router.patch("/tasks/:id", async (req, res) => {
  const userId = req.userId!;
  const existing = await prisma.task.findFirst({ where: { id: req.params.id, userId } });
  if (!existing) return res.status(404).json({ error: "Task not found" });
  const b = req.body ?? {};
  const done = b.done === undefined ? undefined : bool(b.done, "done");
  const task = await prisma.task.update({
    where: { id: existing.id },
    data: {
      ...(b.title !== undefined ? { title: text(b.title, "title", TITLE)! } : {}),
      ...(b.note !== undefined ? { note: text(b.note, "note", LONG) } : {}),
      ...(b.date !== undefined ? { date: day(b.date, "date") } : {}),
      ...(b.urgent !== undefined ? { urgent: bool(b.urgent, "urgent") } : {}),
      ...(b.goalId !== undefined ? { goalId: await ownGoal(userId, b.goalId) } : {}),
      ...(b.projectId !== undefined ? { projectId: await ownProject(userId, b.projectId) } : {}),
      // Completing a finished task again keeps the day it was first done.
      ...(done !== undefined ? { completedAt: done ? existing.completedAt ?? new Date() : null } : {}),
    },
    include: TASK_LINKS,
  });
  res.json(out(task));
});

router.delete("/tasks/:id", async (req, res) => {
  const { count } = await prisma.task.deleteMany({ where: { id: req.params.id, userId: req.userId! } });
  if (!count) return res.status(404).json({ error: "Task not found" });
  res.status(204).send();
});

// ─── Goals, as the planner shows them ────────────────────────────────────────

/** Active goals with their area and how many of their tasks are done. */
router.get("/goals", async (req, res) => {
  const userId = req.userId!;
  const [goals, counts] = await Promise.all([
    prisma.goal.findMany({
      where: { userId, status: "ACTIVE" },
      select: { id: true, title: true, deadline: true, areaId: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.task.groupBy({ by: ["goalId"], where: { userId, goalId: { not: null } }, _count: { _all: true, completedAt: true } }),
  ]);
  const byGoal = new Map(counts.map((c) => [c.goalId, c._count]));
  res.json(goals.map((g) => ({ ...g, tasksDone: byGoal.get(g.id)?.completedAt ?? 0, tasksTotal: byGoal.get(g.id)?._all ?? 0 })));
});

router.patch("/goals/:id", async (req, res) => {
  const userId = req.userId!;
  const areaId = await ownArea(userId, req.body?.areaId);
  const { count } = await prisma.goal.updateMany({ where: { id: req.params.id, userId }, data: { areaId } });
  if (!count) return res.status(404).json({ error: "Goal not found" });
  res.json({ id: req.params.id, areaId });
});

// ─── Areas ───────────────────────────────────────────────────────────────────

router.get("/areas", async (req, res) => {
  res.json(await prisma.area.findMany({ where: { userId: req.userId! }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] }));
});

router.post("/areas", async (req, res) => {
  const userId = req.userId!;
  const b = req.body ?? {};
  const area = await prisma.area.create({
    data: {
      userId,
      name: text(b.name, "name", { max: 80 })!,
      currentState: text(b.currentState, "currentState", LONG),
      idealState: text(b.idealState, "idealState", LONG),
      position: await prisma.area.count({ where: { userId } }),
    },
  });
  res.status(201).json(area);
});

router.patch("/areas/:id", async (req, res) => {
  const existing = await prisma.area.findFirst({ where: { id: req.params.id, userId: req.userId! } });
  if (!existing) return res.status(404).json({ error: "Area not found" });
  const b = req.body ?? {};
  res.json(
    await prisma.area.update({
      where: { id: existing.id },
      data: {
        ...(b.name !== undefined ? { name: text(b.name, "name", { max: 80 })! } : {}),
        ...(b.currentState !== undefined ? { currentState: text(b.currentState, "currentState", LONG) } : {}),
        ...(b.idealState !== undefined ? { idealState: text(b.idealState, "idealState", LONG) } : {}),
      },
    })
  );
});

router.delete("/areas/:id", async (req, res) => {
  const { count } = await prisma.area.deleteMany({ where: { id: req.params.id, userId: req.userId! } });
  if (!count) return res.status(404).json({ error: "Area not found" });
  res.status(204).send();
});

// ─── Projects ────────────────────────────────────────────────────────────────

router.get("/projects", async (req, res) => {
  const userId = req.userId!;
  const [projects, counts] = await Promise.all([
    prisma.project.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    prisma.task.groupBy({ by: ["projectId"], where: { userId, projectId: { not: null } }, _count: { _all: true, completedAt: true } }),
  ]);
  const byProject = new Map(counts.map((c) => [c.projectId, c._count]));
  res.json(projects.map((p) => ({ ...p, tasksDone: byProject.get(p.id)?.completedAt ?? 0, tasksTotal: byProject.get(p.id)?._all ?? 0 })));
});

router.post("/projects", async (req, res) => {
  const userId = req.userId!;
  const b = req.body ?? {};
  const project = await prisma.project.create({
    data: {
      userId,
      name: text(b.name, "name", { max: 120 })!,
      description: text(b.description, "description", LONG),
      status: oneOf(b.status, "status", PROJECT_STATUSES, { optional: true }) ?? "NOW",
      areaId: await ownArea(userId, b.areaId),
    },
  });
  res.status(201).json(project);
});

router.patch("/projects/:id", async (req, res) => {
  const userId = req.userId!;
  const existing = await prisma.project.findFirst({ where: { id: req.params.id, userId } });
  if (!existing) return res.status(404).json({ error: "Project not found" });
  const b = req.body ?? {};
  res.json(
    await prisma.project.update({
      where: { id: existing.id },
      data: {
        ...(b.name !== undefined ? { name: text(b.name, "name", { max: 120 })! } : {}),
        ...(b.description !== undefined ? { description: text(b.description, "description", LONG) } : {}),
        ...(b.status !== undefined ? { status: oneOf(b.status, "status", PROJECT_STATUSES)! } : {}),
        ...(b.areaId !== undefined ? { areaId: await ownArea(userId, b.areaId) } : {}),
      },
    })
  );
});

router.delete("/projects/:id", async (req, res) => {
  const { count } = await prisma.project.deleteMany({ where: { id: req.params.id, userId: req.userId! } });
  if (!count) return res.status(404).json({ error: "Project not found" });
  res.status(204).send();
});

export default router;
