import { z } from "zod";
import { api } from "../client";

const day = (what: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe(`${what} (YYYY-MM-DD)`);
const query = (params: Record<string, unknown>) =>
  new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)] as [string, string])
  ).toString();
const projectStatus = z.enum(["NOW", "NEXT", "LATER", "DONE"]);

/** Planner tools. Tasks are the user's own to-do list, so writes apply directly (marked source MCP), without approval. */
export const plannerTools = [
  {
    name: "get_planner_day",
    description:
      "The user's plan for one day: late tasks, today's tasks, the next seven days, urgent tasks without a day, and " +
      "how many items wait in the inbox.",
    inputSchema: z.object({ date: day("Today in the user's own timezone") }),
    handler: async (params: { date: string }) => api(`/planner/day?${query(params)}`),
  },
  {
    name: "get_tasks",
    description:
      "List or search the user's tasks, earliest day first. Use it to find a task's ID before changing it. All filters are optional.",
    inputSchema: z.object({
      q: z.string().optional().describe("Words in the title"),
      status: z.enum(["open", "done", "all"]).default("open"),
      from: day("Planned on or after this day").optional(),
      to: day("Planned on or before this day").optional(),
      goalId: z.string().optional(),
      projectId: z.string().optional(),
      inbox: z.boolean().optional().describe("true = only items without a day, goal or project"),
      limit: z.number().int().min(1).max(1000).default(200),
    }),
    handler: async (params: Record<string, unknown>) => api(`/planner/tasks?${query(params)}`),
  },
  {
    name: "add_task",
    description: "Add a task. Without a day, goal or project it goes to the inbox.",
    inputSchema: z.object({
      title: z.string(),
      date: day("The day to do it").optional(),
      note: z.string().optional(),
      urgent: z.boolean().optional(),
      goalId: z.string().optional().describe("Goal it is a step toward (get_goals)"),
      projectId: z.string().optional().describe("Project it belongs to (get_projects)"),
    }),
    handler: async (data: Record<string, unknown>) =>
      api("/planner/tasks", { method: "POST", body: { ...data, source: "MCP" } }),
  },
  {
    name: "update_task",
    description:
      "Change a task: re-date it, reword it, link it, complete it (done: true) or reopen it (done: false). " +
      "Only the fields given change; null clears date, note, goalId or projectId.",
    inputSchema: z.object({
      taskId: z.string().describe("Task ID (use get_tasks to find it)"),
      title: z.string().optional(),
      date: day("The day to do it").nullable().optional(),
      note: z.string().nullable().optional(),
      urgent: z.boolean().optional(),
      goalId: z.string().nullable().optional(),
      projectId: z.string().nullable().optional(),
      done: z.boolean().optional(),
    }),
    handler: async ({ taskId, ...data }: { taskId: string } & Record<string, unknown>) =>
      api(`/planner/tasks/${encodeURIComponent(taskId)}`, { method: "PATCH", body: data }),
  },
  {
    name: "delete_task",
    description: "Delete a task for good. To mark it finished, use update_task with done: true instead.",
    inputSchema: z.object({ taskId: z.string() }),
    handler: async ({ taskId }: { taskId: string }) => {
      await api(`/planner/tasks/${encodeURIComponent(taskId)}`, { method: "DELETE" });
      return { deleted: taskId };
    },
  },
  {
    name: "get_areas",
    description: "The parts of the user's life (areas), with the active goals and the projects in each.",
    inputSchema: z.object({}),
    handler: async () => {
      const [areas, goals, projects] = await Promise.all([api("/planner/areas"), api("/planner/goals"), api("/planner/projects")]);
      return { areas, goals, projects };
    },
  },
  {
    name: "add_area",
    description: "Add an area: a lasting part of the user's life, such as health or work.",
    inputSchema: z.object({
      name: z.string(),
      currentState: z.string().optional().describe("How it is now, in the user's words"),
      idealState: z.string().optional().describe("How the user wants it to be"),
    }),
    handler: async (data: Record<string, unknown>) => api("/planner/areas", { method: "POST", body: data }),
  },
  {
    name: "update_area",
    description: "Change an area. Only the fields given change; null clears currentState or idealState.",
    inputSchema: z.object({
      areaId: z.string(),
      name: z.string().optional(),
      currentState: z.string().nullable().optional(),
      idealState: z.string().nullable().optional(),
    }),
    handler: async ({ areaId, ...data }: { areaId: string } & Record<string, unknown>) =>
      api(`/planner/areas/${encodeURIComponent(areaId)}`, { method: "PATCH", body: data }),
  },
  {
    name: "set_goal_area",
    description: "Put a goal in an area, or take it out of its area with null.",
    inputSchema: z.object({ goalId: z.string(), areaId: z.string().nullable() }),
    handler: async ({ goalId, areaId }: { goalId: string; areaId: string | null }) =>
      api(`/planner/goals/${encodeURIComponent(goalId)}`, { method: "PATCH", body: { areaId } }),
  },
  {
    name: "get_projects",
    description: "The user's projects, with their status and how many tasks are done.",
    inputSchema: z.object({}),
    handler: async () => api("/planner/projects"),
  },
  {
    name: "add_project",
    description: "Add a project: something with an end that takes several tasks.",
    inputSchema: z.object({
      name: z.string(),
      description: z.string().optional(),
      status: projectStatus.default("NOW"),
      areaId: z.string().optional(),
    }),
    handler: async (data: Record<string, unknown>) => api("/planner/projects", { method: "POST", body: data }),
  },
  {
    name: "update_project",
    description: "Change a project. Only the fields given change; null clears description or areaId.",
    inputSchema: z.object({
      projectId: z.string(),
      name: z.string().optional(),
      description: z.string().nullable().optional(),
      status: projectStatus.optional(),
      areaId: z.string().nullable().optional(),
    }),
    handler: async ({ projectId, ...data }: { projectId: string } & Record<string, unknown>) =>
      api(`/planner/projects/${encodeURIComponent(projectId)}`, { method: "PATCH", body: data }),
  },
];
