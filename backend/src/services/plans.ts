import { Request, Response, NextFunction } from "express";
import prisma from "./prisma";

export const PLANS = ["PLUS", "PRO"] as const;
export type PaidPlan = (typeof PLANS)[number];
/** The plan in force: a paid plan, or EXPIRED once a trial or subscription has ended. */
export type PlanId = PaidPlan | "EXPIRED";

/** Length of the free trial every new account starts with (Plus features). */
export const TRIAL_DAYS = Number(process.env.TRIAL_DAYS) || 30;

/** Optional areas of the app (same ids as routes/me.ts MODULES). */
type ModuleId = "investments" | "habits" | "fitness" | "goals" | "notes" | "review" | "planner";

export interface Entitlements {
  /** Using the app at all (money, settings data). Off once a trial or plan has ended. */
  access: boolean;
  /** Modules the plan includes. */
  modules: ModuleId[];
  /** Connecting an AI assistant over MCP. */
  mcp: boolean;
  /** Personal access tokens (hive_…) for assistants and automations. */
  apiTokens: boolean;
}

const ALL_MODULES: ModuleId[] = ["investments", "habits", "fitness", "goals", "notes", "review"];

/** What each plan unlocks; mirrors the pricing page (website/src/lib/plans.ts). */
export const ENTITLEMENTS: Record<PlanId, Entitlements> = {
  EXPIRED: { access: false, modules: [], mcp: false, apiTokens: false },
  PLUS: { access: true, modules: ALL_MODULES, mcp: true, apiTokens: false },
  PRO: { access: true, modules: ALL_MODULES, mcp: true, apiTokens: true },
};

const PLAN_NAMES: Record<PaidPlan, string> = { PLUS: "Plus", PRO: "Pro" };

/**
 * The planner is in preview: only the accounts in PLANNER_ACCESS (comma-separated emails, "*" for everyone)
 * have it, whatever their plan. Unset = nobody.
 */
function plannerAccess(email: string): boolean {
  const allowed = (process.env.PLANNER_ACCESS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return allowed.includes("*") || (!!email && allowed.includes(email.toLowerCase()));
}

/** What an account may use now: its plan's entitlements, plus the modules in preview it was given. */
function entitlementsFor(plan: PlanId, email: string): Entitlements {
  const base = ENTITLEMENTS[plan];
  return base.access && plannerAccess(email) ? { ...base, modules: [...base.modules, "planner"] } : base;
}

/** Plan fields for a brand-new account: a free trial of Plus. */
/** Emails with Pro for life, from PLAN_GRANTS (comma-separated, case-insensitive). */
export function lifetimeGrants(): string[] {
  return (process.env.PLAN_GRANTS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export const LIFETIME_PLAN = { plan: "PRO", planExpiresAt: null, planSource: "grant" } as const;

/** The plan a new account starts on: Pro for life when its email is granted, otherwise the free trial. */
export function startingPlan(email: string | undefined, now = new Date()) {
  return email && lifetimeGrants().includes(email.toLowerCase()) ? { ...LIFETIME_PLAN } : trialPlan(now);
}

export function trialPlan(now = new Date()) {
  return { plan: "PLUS", planExpiresAt: new Date(now.getTime() + TRIAL_DAYS * 86_400_000), planSource: "trial" };
}

/** The plan in force now: past its end date a plan (or trial) is EXPIRED. The data stays. */
export function effectivePlan(user: { plan: string; planExpiresAt: Date | null }, now = new Date()): PlanId {
  if (!(PLANS as readonly string[]).includes(user.plan)) return "EXPIRED";
  if (user.planExpiresAt && user.planExpiresAt <= now) return "EXPIRED";
  return user.plan as PaidPlan;
}

export async function entitlementsOf(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { plan: true, planExpiresAt: true, email: true } });
  const plan = effectivePlan(user);
  return { plan, entitlements: entitlementsFor(plan, user.email) };
}

/** Thrown when the user's plan doesn't include something; answered with 403 and code PLAN_REQUIRED. */
export class PlanError extends Error {
  status = 403;
  constructor(message: string, public requiredPlan: PaidPlan) {
    super(message);
  }
}

export function sendPlanError(res: Response, err: PlanError) {
  return res.status(403).json({ error: err.message, code: "PLAN_REQUIRED", requiredPlan: err.requiredPlan });
}

const ENDED = "Your free trial or plan has ended. Choose a plan to keep using Hive; you can still export or delete your data in Settings.";

/** Route guard (after authMiddleware): the account must have an active trial or plan. */
export function requireAccess() {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { entitlements } = await entitlementsOf(req.userId!);
      if (entitlements.access) return next();
      return sendPlanError(res, new PlanError(ENDED, "PLUS"));
    } catch (err) {
      next(err);
    }
  };
}

const MODULE_LABELS: Record<ModuleId, string> = {
  investments: "Investments",
  habits: "Habits",
  fitness: "Fitness",
  goals: "Goals",
  notes: "Notes and journal",
  review: "The weekly review",
  planner: "The planner",
};

/** Route guard (after authMiddleware): the user's plan must include `module`. */
export function requireModule(module: ModuleId) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { entitlements } = await entitlementsOf(req.userId!);
      if (entitlements.modules.includes(module)) return next();
      const message = entitlements.access ? `${MODULE_LABELS[module]} isn't part of your plan.` : ENDED;
      return sendPlanError(res, new PlanError(message, "PLUS"));
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Sets a user's plan. Used by the admin endpoint today and by the payment provider's webhook later.
 * `expiresAt` null = no end date; a date in the past ends the plan.
 */
export async function setPlan(email: string, plan: PaidPlan, expiresAt: Date | null, source: string) {
  const user = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } } });
  if (!user) return null;
  return prisma.user.update({ where: { id: user.id }, data: { plan, planExpiresAt: expiresAt, planSource: source } });
}

export function planSummary(user: { email: string; plan: string; planExpiresAt: Date | null; planSource: string | null }) {
  const plan = effectivePlan(user);
  return {
    plan,
    planExpiresAt: user.planExpiresAt,
    planSource: user.planSource,
    trial: user.planSource === "trial",
    trialDays: TRIAL_DAYS,
    entitlements: entitlementsFor(plan, user.email),
  };
}

export { PLAN_NAMES };
