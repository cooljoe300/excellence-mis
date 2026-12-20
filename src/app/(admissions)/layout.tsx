import { createClient } from '@/lib/supabase/server';
import { getCurrentUserRole } from '@/lib/auth';
import { SiteHeader } from '@/components/admissions/site-header';
import { SiteFooter } from '@/components/admissions/site-footer';
import { SitePopupAd } from '@/components/ads/site-popup-ad';
import { loadPopupAdSettings } from '@/lib/popup-ad-server';
import type { UserRole } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function AdmissionsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let role: UserRole | null = null;

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await (supabase.auth as any).getUser();
    if (user) role = await getCurrentUserRole();
  } catch {
    // Public pages must render even if the auth service is unreachable.
  }

  const popupAd = await loadPopupAdSettings();

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <SiteHeader signedInRole={role} />
      <main className="flex-1">{children}</main>
      <SiteFooter />
      <SitePopupAd ad={popupAd} />
    </div>
  );
}
