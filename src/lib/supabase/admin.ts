import { createClient } from '@supabase/supabase-js';

export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured.');
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function findAuthUserByEmail(
  admin: ReturnType<typeof createAdminClient>,
  email: string
): Promise<{
  user: { id: string; email?: string } | null;
  error: string | null;
}> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return { user: null, error: null };

  const perPage = 1000;
  for (let page = 1; page <= 200; page += 1) {
    const { data, error } = await (admin as any).auth.admin.listUsers({ page, perPage });
    if (error) return { user: null, error: error.message ?? String(error) };

    const users = (data?.users ?? []) as Array<{ id: string; email?: string }>;
    const match = users.find((u) => u.email?.toLowerCase() === normalized);
    if (match) return { user: match, error: null };
    if (users.length < perPage) break;
  }

  return { user: null, error: null };
}
