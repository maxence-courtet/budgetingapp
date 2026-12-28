"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { Search, CornerDownLeft, ArrowRight } from "lucide-react";
import { navItems, ModuleId } from "@/lib/nav";
import { usePreferences } from "@/components/PreferencesProvider";
import { openQuickAdd } from "@/components/QuickAddTransaction";
import { openTask } from "@/components/planner/NewTask";
import { createTaskFromText } from "@/components/planner/usePlanner";
import { getTasks } from "@/lib/api";
import { localISO } from "@/lib/date";
import { relativeDay, Task } from "@/lib/planner";
import { readTask } from "@/lib/taskText";

interface Command {
  id: string;
  label: string;
  hint: string;
  href?: string;
  run?: () => void;
  module?: ModuleId;
}

const OPEN_EVENT = "lh:open-command";

/** Opens the command bar: over the page, full screen on phones. */
export function openCommandBar() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

const ACTIONS: Command[] = [
  { id: "a-task", label: "Add a task", hint: "Planner", run: () => openTask(), module: "planner" },
  { id: "a-transaction", label: "Add a transaction", hint: "Money", run: openQuickAdd },
  { id: "a-month", label: "Start a new month", hint: "Months", href: "/months" },
  { id: "a-habit", label: "Check in a habit", hint: "Habits", href: "/habits", module: "habits" },
  { id: "a-fitness", label: "Log weight or a workout", hint: "Fitness", href: "/fitness", module: "fitness" },
  { id: "a-goal", label: "Add a goal", hint: "Goals", href: "/goals", module: "goals" },
  { id: "a-note", label: "Write a note", hint: "Notes", href: "/notes", module: "notes" },
  { id: "a-journal", label: "Write today’s journal entry", hint: "Journal", href: "/notes?view=journal", module: "notes" },
  { id: "a-trade", label: "Record a trade", hint: "Investments", href: "/investments/trades", module: "investments" },
  { id: "a-review", label: "Review my week", hint: "Review", href: "/review", module: "review" },
  { id: "a-account", label: "Add an account", hint: "Set up", href: "/accounts" },
  { id: "a-category", label: "Add a category", hint: "Set up", href: "/categories" },
  { id: "a-settings", label: "Change theme or accent color", hint: "Settings", href: "/settings" },
];

const PAGES: Command[] = [...navItems, { href: "/settings", label: "Settings" }, { href: "/notes?view=journal", label: "Journal" }].map((i) => ({
  id: `p-${i.href}`,
  label: `Go to ${i.label}`,
  hint: "Page",
  href: i.href,
  module: "module" in i ? i.module : undefined,
}));

export function CommandBar() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [sheet, setSheet] = useState(false);
  /** What had the focus before, to go back to. */
  const opener = useRef<HTMLElement | null>(null);
  const { modules } = usePreferences();
  const planner = modules.includes("planner");
  const inPlanner = usePathname().startsWith("/planner") && planner;
  const [found, setFound] = useState<Task[]>([]);

  useEffect(() => {
    function onOpen() {
      opener.current = document.activeElement as HTMLElement | null;
      // Rendered at once: a hidden field can't take the focus, and on iOS only
      // a focus within the tap itself raises the keyboard.
      flushSync(() => {
        setSheet(true);
        setOpen(true);
      });
      inputRef.current?.focus();
    }
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openCommandBar();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Tasks with these words, open ones first. A failed search only leaves them out.
  useEffect(() => {
    const q = query.trim();
    if (!planner || q.length < 2) return;
    let stale = false;
    const t = setTimeout(() => {
      getTasks({ q, status: "all", limit: "20" })
        .then((list) => !stale && setFound([...list].sort((a, b) => Number(!!a.completedAt) - Number(!!b.completedAt)).slice(0, 4)))
        .catch(() => !stale && setFound([]));
    }, 200);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query, planner]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = [...ACTIONS, ...PAGES].filter((c) => !c.module || modules.includes(c.module));
    const matches = q ? all.filter((c) => `${c.label} ${c.hint}`.toLowerCase().includes(q)) : all.slice(0, 8);
    if (q) {
      matches.splice(planner ? 5 : 8);
      const add: Command[] = [];
      if (planner) {
        const { title, date } = readTask(query, localISO());
        add.push({ id: "add-task", label: `Add task “${title}”`, hint: date ? relativeDay(date) : "Inbox", run: () => createTaskFromText(query) });
      }
      const search: Command = {
        id: "search",
        label: `Search transactions for “${query.trim()}”`,
        hint: "Search",
        href: `/search?query=${encodeURIComponent(query.trim())}`,
      };
      // The planner's pages add first; elsewhere Enter keeps searching.
      matches.push(...(inPlanner ? [...add, search] : [search, ...add]));
      // Last, because they arrive a moment later: nothing already listed moves under the pointer.
      if (q.length > 1) matches.push(...found.map((t) => ({ id: `t-${t.id}`, label: t.title, hint: t.completedAt ? "Done" : t.date ? relativeDay(t.date) : "Task", run: () => openTask(t) })));
    }
    return q ? matches : matches.slice(0, 9);
  }, [query, modules, planner, inPlanner, found]);

  function run(cmd: Command | undefined) {
    if (!cmd) return;
    if (cmd.run) cmd.run();
    else if (cmd.href) router.push(cmd.href);
    close();
  }

  function close() {
    setQuery("");
    setOpen(false);
    setSheet(false);
    inputRef.current?.blur();
    opener.current?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(results[active]);
    } else if (e.key === "Escape") {
      close();
    }
  }

  const showList = open && results.length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Search or add"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
      className={sheet ? "fixed inset-0 z-50 bg-canvas lg:bg-black/30 p-3 lg:pt-[14vh] flex flex-col lg:items-center" : "hidden"}
    >
      <div className="flex items-center gap-2 lg:w-[36rem]">
      <label
        htmlFor="command-input"
        className="flex-1 min-w-0 flex items-center gap-3 h-12 px-4 rounded-xl border border-line-strong bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30 transition-colors cursor-text"
      >
        <Search size={18} className="text-muted shrink-0" aria-hidden="true" />
        <span className="sr-only">Command bar</span>
        <input
          ref={inputRef}
          id="command-input"
          data-bare
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls="command-results"
          aria-activedescendant={showList ? `cmd-${results[active]?.id}` : undefined}
          autoComplete="off"
          placeholder="Search or add"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="flex-1 min-w-0 bg-transparent outline-none text-base lg:text-[15px] text-fg"
        />
        <kbd className="hidden sm:inline text-xs text-muted border border-line-strong rounded-md px-1.5 py-0.5">
          Esc
        </kbd>
      </label>
      {sheet && (
        <button type="button" onClick={close} className="lg:hidden h-12 px-2 text-sm font-medium text-muted hover:text-fg">
          Cancel
        </button>
      )}
      </div>

      {showList && (
        <ul
          id="command-results"
          role="listbox"
          aria-label="Commands"
          className="mt-2 p-1.5 rounded-xl border border-line-strong bg-surface overflow-y-auto lg:w-[36rem] lg:shadow-xl lg:shadow-black/10"
        >
          {results.map((c, i) => (
            <li
              key={c.id}
              id={`cmd-${c.id}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                run(c);
              }}
              onMouseEnter={() => setActive(i)}
              className={`flex items-center gap-3 px-3 h-12 lg:h-10 rounded-lg text-sm cursor-pointer ${
                i === active ? "bg-surface-2 text-fg" : "text-fg-2"
              }`}
            >
              <ArrowRight size={14} className={i === active ? "text-accent" : "text-faint"} aria-hidden="true" />
              <span className="flex-1 truncate">{c.label}</span>
              <span className="text-[11px] text-faint">{c.hint}</span>
              {i === active && <CornerDownLeft size={13} className="text-muted" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
