import { addDays } from "@/lib/habitStats";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const monthOf = (word: string) => MONTHS.indexOf(word.slice(0, 3));
/** Before a day these say something other than "do it then": "tickets for friday", "water plants every monday". */
const NOT_A_DAY = /(^|\s)(for|every|each|until|till|before|after|since|from|last|to|and|or)$/i;

/** The real day `d` `m` (0-based) next falls on, or null (31 April). */
function nextDate(d: number, m: number, year: number | null, today: string): string | null {
  const iso = (y: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const real = (s: string) => {
    const t = Date.parse(`${s}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
  };
  if (year) return real(iso(year)) ? iso(year) : null;
  const y = Number(today.slice(0, 4));
  return [y, y + 1].map(iso).find((s) => real(s) && s >= today) ?? null;
}

/** Each pattern matches only at the end of the text, so "Read Friday's paper" and "monthly report" stay as typed. */
const PATTERNS: [RegExp, (m: RegExpMatchArray, today: string) => string | null][] = [
  [/today/, (_, t) => t],
  [/tomorrow|tmrw/, (_, t) => addDays(t, 1)],
  [/next week/, (_, t) => addDays(t, 7 - ((weekday(t) + 6) % 7))],
  [/in (\d{1,3}) days?/, (m, t) => addDays(t, Number(m[1]))],
  [/in (\d{1,2}) weeks?/, (m, t) => addDays(t, Number(m[1]) * 7)],
  // The coming one: said on a Friday, "friday" is a week away.
  [/(?:this )?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/, (m, t) => addDays(t, (DAYS.indexOf(m[1]) - weekday(t) + 6) % 7 + 1)],
  // "next friday": the one in next week, whatever today is.
  [/next (monday|tuesday|wednesday|thursday|friday|saturday|sunday)/, (m, t) => addDays(t, 7 - ((weekday(t) + 6) % 7) + ((DAYS.indexOf(m[1]) + 6) % 7))],
  [new RegExp(`(\\d{1,2}) ${MONTH}(?: (\\d{4}))?`), (m, t) => nextDate(Number(m[1]), monthOf(m[2]), m[3] ? Number(m[3]) : null, t)],
  [new RegExp(`${MONTH} (\\d{1,2})(?:,? (\\d{4}))?`), (m, t) => nextDate(Number(m[2]), monthOf(m[1]), m[3] ? Number(m[3]) : null, t)],
];
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/** "Call mum on friday" → the title without its last words, and the day they mean. No day at the end → date null. */
export function readTask(text: string, today: string): { title: string; date: string | null } {
  const whole = text.trim();
  // The longest match wins: "next friday" over "friday".
  let best: { title: string; date: string } | null = null;
  for (const [pattern, toDate] of PATTERNS) {
    const m = whole.match(new RegExp(`\\s+(?:(?:on|by) )?(?:${pattern.source})$`, "i"));
    const date = m && toDate(m.map((x) => x?.toLowerCase()) as RegExpMatchArray, today);
    const title = m ? whole.slice(0, m.index).trim() : "";
    if (date && title && !NOT_A_DAY.test(title) && (!best || title.length < best.title.length)) best = { title, date };
  }
  return best ?? { title: whole, date: null };
}
