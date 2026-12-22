import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import type { UserRole } from '@/lib/types';

function resolveRole(profileRole: string | null | undefined): UserRole | null {
  const role = profileRole;
  if (role === 'superadmin' || role === 'admin' || role === 'staff' || role === 'teacher' || role === 'student') {
    return role;
  }
  // Return null for inactive or unknown roles - do NOT default to staff
  return null;
}

function safeNextPath(path: string | null): string | null {
  if (!path || !path.startsWith('/') || path.startsWith('//')) return null;
  return path;
}

export async function updateSession(request: NextRequest) {
  try {
    let supabaseResponse = NextResponse.next({ request });

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) =>
              request.cookies.set(name, value)
            );
            // Recreate the response so refreshed auth cookies are written back
            // to the browser, and also make them available on redirects below.
            supabaseResponse = NextResponse.next({ request });
            cookiesToSet.forEach(({ name, value, options }) =>
              supabaseResponse.cookies.set(name, value, options)
            );
          },
        },
      }
    );

    const redirectWithAuthCookies = (url: URL) => {
      const response = NextResponse.redirect(url);
      supabaseResponse.cookies.getAll().forEach((cookie) => {
        response.cookies.set(cookie);
      });
      return response;
    };

    const {
      data: { user },
    } = await (supabase.auth as any).getUser();

    const pathname = request.nextUrl.pathname;
    const isAuthPage =
      pathname.startsWith('/login') ||
      pathname.startsWith('/signup');
    const isDashboard = pathname.startsWith('/dashboard');
    const isStudentSignup = pathname.startsWith('/student/signup');
    const isStudentPwaAsset =
      pathname === '/student/manifest.webmanifest' ||
      pathname === '/student/sw.js' ||
      pathname === '/sw-student.js';
    const isStudentPortal =
      pathname.startsWith('/student') && !isStudentSignup && !isStudentPwaAsset;

    if (!user && isDashboard) {
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      return redirectWithAuthCookies(url);
    }

    if (!user && isStudentPortal) {
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      url.searchParams.set('next', pathname);
      return redirectWithAuthCookies(url);
    }

    if (user) {
      let role: UserRole | null = null;

      // Always check the database profile role and must_change_password flag.
      // user_metadata is user-editable and must not grant portal access.
      const isProtectedRoute = isDashboard || isStudentPortal || isAuthPage || isStudentSignup;
      const isChangePasswordPage = pathname === '/change-password';
      const isStudentChangePasswordPage = pathname === '/student/change-password';

      if (isProtectedRoute) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('role, must_change_password')
          .eq('id', user.id)
          .maybeSingle();

        role = resolveRole(profile?.role);

        // Check if user must change password - this takes priority over everything
        if (profile?.must_change_password && !isChangePasswordPage && !isStudentChangePasswordPage) {
          const url = request.nextUrl.clone();
          if (role === 'student') {
            url.pathname = '/student/change-password';
          } else {
            url.pathname = '/change-password';
          }
          return redirectWithAuthCookies(url);
        }
      }

      // If role cannot be determined, redirect to error page
      if (!role && (isDashboard || isStudentPortal || isAuthPage || isStudentSignup)) {
        const url = request.nextUrl.clone();
        url.pathname = '/role-error';
        return redirectWithAuthCookies(url);
      }

      if (role === 'student' && isDashboard) {
        const url = request.nextUrl.clone();
        url.pathname = '/student';
        return redirectWithAuthCookies(url);
      }

      if (role && role !== 'student' && isStudentPortal) {
        const url = request.nextUrl.clone();
        url.pathname = '/dashboard';
        return redirectWithAuthCookies(url);
      }

      if (isAuthPage) {
        const url = request.nextUrl.clone();
        const next = safeNextPath(request.nextUrl.searchParams.get('next'));
        if (next) {
          url.pathname = next;
          url.search = '';
        } else {
          url.pathname = role === 'student' ? '/student' : '/dashboard';
        }
        return redirectWithAuthCookies(url);
      }

      if (isStudentSignup) {
        const url = request.nextUrl.clone();
        url.pathname = role === 'student' ? '/student/register' : '/dashboard';
        return redirectWithAuthCookies(url);
      }
    }

    return supabaseResponse;
  } catch (error) {
    console.error('Middleware error:', error);
    return NextResponse.next();
  }
}
