import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getCurrentUserRole } from '@/lib/auth';
import { reconcileCoopPayments } from '@/lib/coop-reconciliation';

export const dynamic = 'force-dynamic';

function secretMatches(provided: string, expected: string) {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function authorize(request: Request) {
  const expected = process.env.CRON_SECRET?.trim() || process.env.COOP_SYNC_SECRET?.trim();
  const header = request.headers.get('authorization') ?? '';
  const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (expected && bearer && secretMatches(bearer, expected)) return true;

  // Allow a signed-in staff member to trigger a reconcile manually as well.
  const role = await getCurrentUserRole();
  return role === 'superadmin' || role === 'admin' || role === 'staff';
}

async function handle(request: Request) {
  if (!(await authorize(request))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const result = await reconcileCoopPayments();
  if (result.feeApproved > 0 || result.admissionApproved > 0) {
    revalidatePath('/dashboard/fees');
    revalidatePath('/dashboard/admissions');
    revalidatePath('/student/fees');
    revalidatePath('/student');
  }

  return NextResponse.json(result, { status: result.error ? 500 : 200 });
}

// Vercel Cron uses GET; external schedulers can POST.
export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
