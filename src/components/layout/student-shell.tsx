'use client';

import { useState } from 'react';
import { Menu } from 'lucide-react';
import { Sidebar } from './sidebar';
import { NotificationDropdown } from '@/components/notifications/notification-dropdown';
import { AnnouncementPopup } from '@/components/notifications/announcement-popup';
import type { UserRole } from '@/lib/types';
import { InstallAppButton } from '@/components/student/install-app-button';
import { InstallAppPrompt } from '@/components/student/install-app-prompt';

export function StudentShell({
  children,
  userName,
  onlineClassesLocked = false,
}: {
  children: React.ReactNode;
  userName: string;
  onlineClassesLocked?: boolean;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const userRole: UserRole = 'student';

  return (
    <div className="flex h-screen bg-background">
      <Sidebar
        userName={userName}
        userRole={userRole}
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
        lockedOnlineClasses={onlineClassesLocked}
      />

      <div className="flex flex-1 flex-col min-w-0">
        {/* Mobile top bar */}
        <header className="flex items-center justify-between gap-3 border-b border-border bg-white px-4 py-3 lg:hidden shrink-0">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 transition-colors"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <p className="text-sm font-semibold text-slate-900">VIRTUAL & LEADERSHIP EXCELLENCE</p>
              <p className="text-xs text-muted">Student MIS</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <NotificationDropdown />
            <InstallAppButton />
          </div>
        </header>

        {/* Desktop header */}
        <header className="hidden lg:flex items-center justify-between border-b border-border bg-white px-6 py-3 shrink-0">
          <div>
            <p className="text-sm font-semibold text-slate-900">VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED</p>
            <p className="text-xs text-muted">Student Portal</p>
          </div>
          <div className="flex items-center gap-2">
            <NotificationDropdown />
            <InstallAppButton />
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">
          <div className="px-4 py-6 sm:px-6 sm:py-8">{children}</div>
        </main>
      </div>
      <InstallAppPrompt />
      <AnnouncementPopup />
    </div>
  );
}
