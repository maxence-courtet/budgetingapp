"use client";

import { usePathname } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { BottomNav } from "@/components/BottomNav";
import { SectionTabs } from "@/components/SectionTabs";
import { CommandBar } from "@/components/CommandBar";
import { Welcome } from "@/components/Welcome";
import { SpotlightTour } from "@/components/SpotlightTour";
import { PlanGate, TrialBanner } from "@/components/PlanGate";
import { PreferencesProvider } from "@/components/PreferencesProvider";
import { QuickAddTransaction } from "@/components/QuickAddTransaction";
import { NewTask } from "@/components/planner/NewTask";
import { Notice } from "@/components/ui/Notice";

// The login and consent pages render on their own, without the app navigation.
const STANDALONE_PAGES = ["/login", "/consent", "/reset-password"];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (STANDALONE_PAGES.includes(pathname)) return <>{children}</>;

  return (
    <PreferencesProvider>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:top-4 focus:left-4 focus:px-4 focus:py-2 focus:bg-surface focus:text-fg focus:rounded-lg focus:border focus:border-line focus:shadow-soft focus:text-sm focus:font-medium"
      >
        Skip to main content
      </a>
      <div className="flex min-h-screen">
        <Sidebar />
        <main id="main-content" className="flex-1 min-w-0 pt-14 lg:pt-0 lg:ml-52">
          <div className="max-w-[1152px] mx-auto px-4 sm:px-9 pt-5 lg:pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-12">
            <TrialBanner />
            <SectionTabs />
            <PlanGate>{children}</PlanGate>
          </div>
        </main>
      </div>
      <BottomNav />
      <CommandBar />
      <QuickAddTransaction />
      <NewTask />
      <Notice />
      <Welcome />
      <SpotlightTour />
    </PreferencesProvider>
  );
}
