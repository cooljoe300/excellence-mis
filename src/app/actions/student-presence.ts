'use server';

import { createClient } from '@/lib/supabase/server';

// Called by the student portal every minute to mark the signed-in user as
// active. The admin students list treats a heartbeat within the last few
// minutes as "online".
export async function heartbeatStudentPresence(): Promise<{ ok: boolean }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { ok: false };

  const { error } = await supabase
    .from('profiles')
    .update({ last_seen_at: new Date().toISOString() })
    .eq('id', user.id);

  if (error) {
    console.error('Student presence heartbeat failed:', error.message);
    return { ok: false };
  }

  return { ok: true };
}
