// Creates the demo account and fills it with sample data through the real sign-up and API
// (run by start.mjs on first launch). Usage: cd dev && npm run seed   (frontend and backend must be running)
import { sampleInvestments } from "./sample-investments.mjs";

const APP = "http://localhost:3000";
const API = "http://localhost:3001/api";
const DEMO = { email: "demo@hive.local", password: "hive-demo-password", name: "Demo" };

// Sign up (or in, if the account already exists) and exchange the session for an API token, like the web app does.
async function demoToken() {
  const headers = { "Content-Type": "application/json", Origin: APP };
  let r = await fetch(`${APP}/api/auth/sign-up/email`, { method: "POST", headers, body: JSON.stringify(DEMO) });
  if (!r.ok) r = await fetch(`${APP}/api/auth/sign-in/email`, { method: "POST", headers, body: JSON.stringify(DEMO) });
  if (!r.ok) throw new Error(`Could not sign in the demo account: ${r.status} ${await r.text()}`);
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const t = await fetch(`${APP}/api/auth/token`, { headers: { Cookie: cookie } });
  const { accessToken } = await t.json();
  if (!accessToken) throw new Error("Could not get an API token for the demo account");
  return accessToken;
}

const H = { "Content-Type": "application/json", Authorization: `Bearer ${await demoToken()}` };
async function post(path, body) {
  const r = await fetch(API + path, { method: "POST", headers: H, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${path} ${r.status} ${JSON.stringify(j)}`);
  return j;
}
const today = new Date();
const d = (daysAgo) => new Date(Date.now() - daysAgo * 864e5).toISOString().slice(0, 10);
const checking = await post("/accounts", { name: "Main Checking", type: "CHECKING" });
const savings = await post("/accounts", { name: "Savings", type: "SAVINGS" });
const cats = {};
for (const n of ["Salary", "Rent", "Groceries", "Dining Out", "Transport", "Savings Transfer"]) cats[n] = (await post("/categories", { name: n })).id;
const month = await post("/months", { month: today.getMonth() + 1, year: today.getFullYear() });
const tx = [
  ["INCOME", 3, 5200, "Salary", "Salary", { toAccountId: checking.id }],
  ["SPENDING", 3, 1650, "Rent", "Rent", { fromAccountId: checking.id }],
  ["SPENDING", 2, 142.3, "Weekly groceries", "Groceries", { fromAccountId: checking.id }],
  ["SPENDING", 1, 68.5, "Dinner with friends", "Dining Out", { fromAccountId: checking.id }],
  ["SPENDING", 1, 45, "Lunch out", "Dining Out", { fromAccountId: checking.id }],
  ["SPENDING", 0, 89, "Monthly transit pass", "Transport", { fromAccountId: checking.id }],
  ["TRANSFER", 2, 800, "Monthly savings", "Savings Transfer", { fromAccountId: checking.id, toAccountId: savings.id }],
];
for (const [type, ago, amount, description, cat, accts] of tx)
  await post("/transactions", { type, date: d(ago), amount, description, status: "PAID", categoryId: cats[cat], monthId: month.id, ...accts });
// Eleven earlier months, a little different each time, and a budget that this month's dining out goes over.
const budget = await post("/budgets", { name: "Usual month" });
for (const [cat, amount] of [["Rent", 1650], ["Groceries", 420], ["Dining Out", 90], ["Transport", 120]])
  await post(`/budgets/${budget.id}/definitions`, { type: "SPENDING", amount, categoryId: cats[cat], fromAccountId: checking.id });
await fetch(`${API}/months/${month.id}`, { method: "PUT", headers: H, body: JSON.stringify({ budgetTemplateId: budget.id }) });
const past = [];
for (let ago = 1; ago <= 11; ago++) {
  const first = new Date(Date.UTC(today.getFullYear(), today.getMonth() - ago, 1));
  const on = (day) => new Date(first.getTime() + (day - 1) * 864e5).toISOString().slice(0, 10);
  const vary = (base, by) => Math.round(base + by * Math.sin(ago * 2.4));
  for (const [type, day, amount, description, cat, accts] of [
    ["INCOME", 25, 5200, "Salary", "Salary", { toAccountId: checking.id }],
    ["SPENDING", 1, 1650, "Rent", "Rent", { fromAccountId: checking.id }],
    ["SPENDING", 12, vary(390, 70), "Groceries", "Groceries", { fromAccountId: checking.id }],
    ["SPENDING", 18, vary(120, 80), "Dinners out", "Dining Out", { fromAccountId: checking.id }],
    ["SPENDING", 5, 89, "Monthly transit pass", "Transport", { fromAccountId: checking.id }],
    ["TRANSFER", 26, 800, "Monthly savings", "Savings Transfer", { fromAccountId: checking.id, toAccountId: savings.id }],
  ]) past.push({ type, date: on(day), amount, description, status: "PAID", categoryId: cats[cat], ...accts });
}
await post("/transactions/import", { transactions: past });
// Two made-up investment accounts, each with a statement and its trades.
for (const { name, statement, trades } of sampleInvestments()) {
  const account = await post("/accounts", { name, type: "investment" });
  for (const t of trades) await post("/investments/trades", { ...t, accountId: account.id });
  const r = await fetch(`${API}/investments/statements/${account.id}`, { method: "PUT", headers: H, body: JSON.stringify(statement) });
  if (!r.ok) throw new Error(`Statement for ${name}: ${r.status} ${await r.text()}`);
}
const habits = [];
for (const [name, rate] of [["Morning run", 0.6], ["Read 20 minutes", 0.9], ["No sugar", 0.3]]) {
  const h = await post("/habits", { name, frequency: "DAILY" }); habits.push(h);
  for (let i = 0; i < 7; i++) if ((i * 37 + name.length) % 10 < rate * 10) await post(`/habits/${h.id}/logs`, { date: d(i), completed: true });
}
// Fitness is health data: the API refuses it until the account has given consent.
await fetch(`${API}/me`, { method: "PATCH", headers: H, body: JSON.stringify({ healthConsent: true }) });
for (let i = 0; i < 6; i++) await post("/fitness", { type: "WEIGHT", value: 79.4 - i * 0.3, unit: "kg", date: d(25 - i * 5) });
await post("/fitness", { type: "BODY_FAT", value: 19.2, unit: "%", date: d(2) });
await post("/fitness", { type: "STEPS", value: 8432, unit: "steps", date: d(1) });
await post("/fitness", { type: "WEIGHT", value: 77.6, unit: "kg", date: d(0), source: "MCP" });
await post("/goals", { title: "Emergency fund", type: "FINANCIAL", targetValue: 10000, unit: "EUR", deadline: d(-180) });
const weightGoal = await post("/goals", { title: "Reach 76 kg", type: "FITNESS", targetValue: 76, startValue: 79.4, unit: "kg", deadline: d(-20) });
await fetch(`${API}/goals/${weightGoal.id}/progress`, { method: "PATCH", headers: H, body: JSON.stringify({ currentValue: 77.6 }) });
await post("/goals", { title: "Read 12 books this year", type: "PERSONAL", targetValue: 12, unit: "books", deadline: d(-88) });
await post("/notes", { title: "Q4 priorities", content: "- Build the emergency fund\n- Run 3x per week\n- Cut dining out", tags: ["planning", "finance"] });
await post("/notes", { title: "Workout ideas", content: "Try interval runs on Tuesdays.", tags: ["fitness"] });
// Planner: areas, projects, and tasks spread over the coming weeks.
await fetch(`${API}/me`, {
  method: "PATCH", headers: H, body: JSON.stringify({ modules: ["investments", "habits", "fitness", "goals", "notes", "review", "planner"] }),
});
const health = await post("/planner/areas", { name: "Health", currentState: "I run when I feel like it.", idealState: "I move most days and sleep well." });
const home = await post("/planner/areas", { name: "Home" });
const italian = await post("/goals", { title: "Speak Italian", type: "PERSONAL", deadline: d(-270) });
const race = await post("/goals", { title: "Run a 10 km race", type: "FITNESS", deadline: d(-160) });
await fetch(`${API}/planner/goals/${race.id}`, { method: "PATCH", headers: H, body: JSON.stringify({ areaId: health.id }) });
const paint = await post("/planner/projects", { name: "Paint the living room", description: "Before spring", areaId: home.id });
await post("/planner/projects", { name: "Sort ten years of photos", status: "LATER" });
const plannerTasks = [
  // title, days from today (null = no day), links, done
  ["Finish lesson 11", -4, { goalId: italian.id }, true],
  ["Finish lesson 12", 3, { goalId: italian.id }],
  ["Book a week in Turin", 40, { goalId: italian.id }],
  ["Buy proper shoes", -10, { goalId: race.id }, true],
  ["Run twice in one week", 0, { goalId: race.id }],
  ["Run 5 km without stopping", 27, { goalId: race.id }],
  ["Sign up for the race", 55, { goalId: race.id }],
  ["Choose the colour", -1, { projectId: paint.id }],
  ["Paint the first wall", 5, { projectId: paint.id }],
  ["Call the dentist", null, { urgent: true }],
  ["Change the hallway bulb", null, {}],
  ["Buy brushes", null, { projectId: paint.id }],
];
for (const [title, inDays, rest, done] of plannerTasks) {
  const t = await post("/planner/tasks", { title, date: inDays === null ? null : d(-inDays), ...rest });
  if (done) await fetch(`${API}/planner/tasks/${t.id}`, { method: "PATCH", headers: H, body: JSON.stringify({ done: true }) });
}
// Training: a plan in its third week, with the first two logged.
const monday = new Date(Date.now() - (((new Date().getDay() + 6) % 7) + 14) * 864e5).toISOString().slice(0, 10);
const lift = (name, sets, min, max, start, rest) => ({ type: "sets", name, sets, min, max, start, hint: rest });
const run = (target, step) => [
  { type: "number", name: "Distance", unit: "km", target, step, total: true }, { type: "time", name: "Time" },
  { type: "number", name: "Average heart rate", unit: "bpm" }, { type: "number", name: "Effort", unit: "of 10" },
];
let plan = await post("/training/plans", {
  title: "10 km race and strength", startDate: monday, weeks: 12, goalId: race.id,
  settings: { pace: { km: 5, seconds: 1680, goal: 340 }, weeks: { 6: { label: "Lighter week", light: true }, 12: { label: "Race week" } } },
  workouts: [
    { name: "Upper body", days: [0], blocks: [lift("Bench press", 3, 6, 10, 40, "2 min rest"), lift("Row", 3, 8, 12, 35, "2 min rest"), { ...lift("Pull-up", 3, 4, 8, 0, "2 min rest"), bodyweight: true }] },
    { name: "Easy run", days: [1], blocks: run(4, 0.2) },
    { name: "Legs", days: [3], hard: true, blocks: [lift("Squat", 3, 5, 8, 50, "3 min rest"), lift("Calf raise", 3, 10, 15, 30, "90 s rest")] },
    { name: "Long run", days: [6], hard: true, blocks: run(6, 0.4) },
  ],
});
const change = async (path, body) => {
  const r = await fetch(API + path, { method: "PATCH", headers: H, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path} ${r.status} ${await r.text()}`);
  return r.json();
};
for (const { id } of plan.sessions.filter((s) => s.week <= 2)) {
  // Targets follow from what is logged before, so read them again each time.
  const s = plan.sessions.find((x) => x.id === id);
  const { blocks } = plan.workouts.find((w) => w.id === s.workoutId);
  const log = {};
  for (const b of blocks) {
    const t = s.targets[b.id];
    if (b.type === "sets") log[b.id] = { kg: t.kg, reps: Array(t.sets).fill(t.reps + 1) };
    else if (b.unit === "km") log[b.id] = { value: t.value };
    else if (b.type === "time") log[b.id] = { value: Math.round(s.targets[blocks[0].id].value * 375) };
    else log[b.id] = { value: b.unit === "bpm" ? 146 : 4 };
  }
  plan = await change(`/training/sessions/${id}`, { log });
}
console.log("SEEDED");
