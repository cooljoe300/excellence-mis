import { redirect } from 'next/navigation';

export default function SignupPage() {
  // Public student registration is closed. Staff accounts are created by
  // administrators through the dashboard.
  redirect('/login');
}
