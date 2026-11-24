import type { Metadata, Viewport } from 'next';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getRoleFromMetadata } from '@/lib/auth';
import { StudentShell } from '@/components/layout/student-shell';
import { RegisterStudentServiceWorker } from '@/components/student/register-student-sw';
import { PresenceHeartbeat } from '@/components/student/presence-heartbeat';

export const metadata: Metadata = {
  title: 'Student Portal | VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
  description: 'Register units, pay fees, and manage your student profile at VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED.',
  manifest: '/student/manifest.webmanifest',
  applicationName: 'VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
  appleWebApp: {
    capable: true,
    title: 'VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
    statusBarStyle: 'default',
  },
  icons: {
    icon: [
      { url: '/logo.png', sizes: '720x203', type: 'image/png' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/apple-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  themeColor: '#002060',
};

export default async function StudentPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await (supabase.auth as any).getUser();

  if (!user) redirect('/login');

  const metaRole = getRoleFromMetadata(user.user_metadata);
  if (metaRole && metaRole !== 'student') redirect('/dashboard');

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, role')
    .eq('id', user.id)
    .maybeSingle();

  const role = profile?.role ?? metaRole;
  if (role && role !== 'student') redirect('/dashboard');

  const userName = profile?.full_name ?? user.email ?? 'Student';

  return (
    <>
      <RegisterStudentServiceWorker />
      <PresenceHeartbeat />
      <StudentShell userName={userName}>
        {children}
      </StudentShell>
    </>
  );
}
