"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Settings, Search, X } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { HiveLogo } from "@/components/HiveLogo";
import { usePreferences } from "@/components/PreferencesProvider";
import { openCommandBar } from "@/components/CommandBar";
import { MainAction } from "@/components/MainAction";
import { sideItems, moreItems, NavItem, isEnabled, matchesPath } from "@/lib/nav";

const OPEN_MENU_EVENT = "lh:open-menu";

/** Opens the navigation drawer on phones (the bottom bar's "More"). */
export function openMenu() {
  window.dispatchEvent(new Event(OPEN_MENU_EVENT));
}

export function Sidebar() {
  const pathname = usePathname();
  const { data: session } = authClient.useSession();
  const user = session?.user;
  const { modules } = usePreferences();
  const [mobileOpen, setMobileOpen] = useState(false);

  const opener = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);

  // The mobile drawer opens from the bottom bar, and closes on navigation and on Escape.
  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    const onOpen = () => {
      opener.current = document.activeElement as HTMLElement | null;
      setMobileOpen(true);
    };
    window.addEventListener(OPEN_MENU_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_MENU_EVENT, onOpen);
  }, []);
  // While open: focus moves into the drawer and stays there, and the page behind doesn't scroll.
  // On close, focus returns to the menu button.
  useEffect(() => {
    if (!mobileOpen) {
      // Focus goes back to whatever opened the drawer (the bottom bar's More button).
      if (wasOpen.current) opener.current?.focus();
      wasOpen.current = false;
      return;
    }
    wasOpen.current = true;
    closeButtonRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setMobileOpen(false);
      if (e.key !== "Tab" || !asideRef.current) return;
      const items = asideRef.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])");
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen]);

  const main = sideItems.filter((i) => isEnabled(i, modules));
  const more = moreItems.filter((i) => isEnabled(i, modules));

  return (
    <>
    <div className="lg:hidden fixed top-0 inset-x-0 z-30 h-14 flex items-center gap-3 px-4 bg-side border-b border-line">
      <Link href="/" aria-label="Hive home" className="mr-auto">
        <HiveLogo size={24} />
      </Link>
      <button
        type="button"
        onClick={openCommandBar}
        aria-label="Search"
        data-tour="search"
        className="w-10 h-10 -mr-2 rounded-lg flex items-center justify-center text-fg hover:bg-surface-2"
      >
        <Search size={20} aria-hidden="true" />
      </button>
    </div>
    {mobileOpen && (
      <div className="lg:hidden fixed inset-0 z-40 bg-black/50" onClick={() => setMobileOpen(false)} aria-hidden="true" />
    )}
    <aside
      ref={asideRef}
      id="sidebar"
      {...(mobileOpen ? { role: "dialog", "aria-modal": true, "aria-label": "Menu" } : {})}
      className={`fixed inset-y-0 left-0 w-64 lg:w-52 bg-side border-r border-line flex flex-col z-50 transition-transform duration-200 lg:translate-x-0 lg:visible ${
        mobileOpen ? "translate-x-0" : "-translate-x-full invisible"
      }`}
    >
      <button
        type="button"
        ref={closeButtonRef}
        onClick={() => setMobileOpen(false)}
        aria-label="Close menu"
        className="lg:hidden absolute top-4 right-3 w-9 h-9 rounded-lg flex items-center justify-center text-muted hover:text-fg hover:bg-surface-2"
      >
        <X size={18} aria-hidden="true" />
      </button>
      <div className="flex items-center gap-1 pl-[22px] pr-3 pt-[18px] pb-4">
        <Link href="/" aria-label="Hive home" className="mr-auto">
          <HiveLogo size={22} />
        </Link>
        <button
          type="button"
          onClick={openCommandBar}
          aria-label="Search"
          title="Search (⌘K)"
          data-tour="search"
          className="hidden lg:flex w-9 h-9 rounded-lg items-center justify-center text-muted hover:text-fg hover:bg-surface-2"
        >
          <Search size={17} aria-hidden="true" />
        </button>
        <span className="hidden lg:block" data-tour="add">
          <MainAction />
        </span>
      </div>

      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-2">
        <ul role="list" className="space-y-0.5">
          {main.map((item) => <NavLink key={item.href} item={item} pathname={pathname} tour={item.href === "/money" ? "money" : undefined} />)}
        </ul>
        {more.length > 0 && (
          <ul role="list" aria-label="More" className="mt-3 pt-3 border-t border-line space-y-0.5">
            {more.map((item, i) => <NavLink key={item.href} item={item} pathname={pathname} tour={i === 0 ? "life" : undefined} />)}
          </ul>
        )}
      </nav>

      <div className="border-t border-line px-3 py-3 space-y-0.5">
        {user?.email && <p className="px-3 mb-1 text-xs text-muted truncate">{user.email}</p>}
        <Link
          href="/settings"
          data-tour="settings"
          aria-current={pathname.startsWith("/settings") ? "page" : undefined}
          className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
            pathname.startsWith("/settings")
              ? "bg-surface-2 text-fg"
              : "text-muted hover:text-fg hover:bg-surface-2"
          }`}
        >
          <Settings size={17} strokeWidth={1.7} aria-hidden="true" />
          Settings
        </Link>
        <button
          type="button"
          onClick={() => authClient.signOut().finally(() => (window.location.href = "/login"))}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-muted hover:text-fg hover:bg-surface-2 transition-colors"
        >
          <LogOut size={17} strokeWidth={1.7} aria-hidden="true" />
          Sign out
        </button>
      </div>
    </aside>
    </>
  );
}

function NavLink({ item, pathname, tour }: { item: NavItem; pathname: string; tour?: string }) {
  const { href, label, icon: Icon } = item;
  const active = matchesPath(item, pathname);
  return (
    <li>
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        data-tour={tour}
        className={`flex items-center gap-2.5 px-2.5 h-10 rounded-lg text-[15px] transition-colors ${active ? "bg-[color-mix(in_oklab,var(--fg)_6%,var(--side))] font-semibold text-fg" : "font-medium text-fg-2 hover:text-fg hover:bg-surface-2"}`}
      >
        <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
        <span className="flex-1 whitespace-nowrap tracking-[-0.01em]">{label}</span>
      </Link>
    </li>
  );
}
