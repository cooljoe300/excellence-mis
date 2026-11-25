import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { getProfile } from '@/app/actions/dashboard';
import { getAnnouncements } from '@/app/actions/announcements';
import { AnnouncementsManager } from '@/components/announcements/announcements-manager';

export default async function AnnouncementsPage() {
  const profile = await getProfile();
  if (!profile || !['superadmin', 'admin', 'staff'].includes(profile.role)) {
    redirect('/dashboard');
  }

  const announcements = await getAnnouncements();

  return (
    <div>
      <PageHeader
        title="Announcements"
        description="Publish news that pops up automatically for students and staff when they open the portal."
      />
      <AnnouncementsManager initialAnnouncements={announcements} />
    </div>
  );
}
