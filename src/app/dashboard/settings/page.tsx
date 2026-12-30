import Link from 'next/link';
import {
  Bell,
  CreditCard,
  ExternalLink,
  Megaphone,
  Settings2,
  type LucideIcon,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getProfile } from '@/app/actions/dashboard';
import {
  getAdmissionNumberFormat,
  getAdmissionYear,
  getPaymentSettings,
  getRecordingAccessSettings,
  getRetakeFeeSettings,
  getSystemSettings,
} from '@/app/actions/system-settings';
import { getPrograms } from '@/app/actions/programs';
import { isPesapalConfigured, getPesapalMissingConfig } from '@/lib/pesapal';
import { getCoopPaymentsMissingConfig, isCoopPaymentsConfigured } from '@/lib/coop-payments';
import { AdmissionFormatCard } from '@/components/settings/admission-format-card';
import { PaymentSettingsCard } from '@/components/settings/payment-settings-card';
import { WhatsAppSettingsCard } from '@/components/settings/whatsapp-settings-card';
import { ApprovalNotificationsCard } from '@/components/settings/approval-notifications-card';
import { getApprovalNotificationSettings } from '@/app/actions/approval-notifications';
import { RecordingAccessSettingsCard } from '@/components/settings/recording-access-settings-card';
import { RetakeFeeSettingsCard } from '@/components/settings/retake-fee-settings-card';
import { PopupAdSettingsCard } from '@/components/settings/popup-ad-settings-card';
import { loadPopupAdSettings } from '@/lib/popup-ad-server';
import { cn } from '@/lib/utils';

type SettingsTabId = 'general' | 'payments' | 'notifications' | 'access';

interface SettingsTab {
  id: SettingsTabId;
  label: string;
  description: string;
  icon: LucideIcon;
  adminOnly?: boolean;
}

const SETTINGS_TABS: SettingsTab[] = [
  {
    id: 'general',
    label: 'General',
    description: 'Profile, admissions numbering and integrations',
    icon: Settings2,
  },
  {
    id: 'payments',
    label: 'Payments & Fees',
    description: 'Payment channels and retake unit pricing',
    icon: CreditCard,
    adminOnly: true,
  },
  {
    id: 'notifications',
    label: 'Notifications',
    description: 'WhatsApp and staff approval alerts',
    icon: Bell,
    adminOnly: true,
  },
  {
    id: 'access',
    label: 'Access & Content',
    description: 'Recording access and public popup advert',
    icon: Megaphone,
    adminOnly: true,
  },
];

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const profile = await getProfile();
  const isAdmin = profile?.role === 'superadmin' || profile?.role === 'admin';
  const admissionFormat = isAdmin ? await getAdmissionNumberFormat() : null;
  const admissionYear = isAdmin ? await getAdmissionYear() : null;
  const programs = isAdmin ? await getPrograms() : [];
  const paymentSettings = isAdmin ? await getPaymentSettings() : null;
  const recordingAccessSettings = isAdmin ? await getRecordingAccessSettings() : null;
  const retakeFeeSettings = isAdmin ? await getRetakeFeeSettings() : null;
  const systemSettings = isAdmin ? await getSystemSettings() : [];
  const pesapalConfigured = isPesapalConfigured();
  const pesapalMissingConfig = getPesapalMissingConfig();
  const coopConfigured = isCoopPaymentsConfigured();
  const coopMissingConfig = getCoopPaymentsMissingConfig();
  const approvalNotificationSettings = isAdmin ? await getApprovalNotificationSettings() : null;
  const popupAdSettings = isAdmin ? await loadPopupAdSettings() : null;

  const { tab } = await searchParams;
  const visibleTabs = SETTINGS_TABS.filter((item) => !item.adminOnly || isAdmin);
  const activeTab = visibleTabs.find((item) => item.id === tab) ?? visibleTabs[0];
  const ActiveIcon = activeTab.icon;

  // Extract WhatsApp settings
  const whatsappSettings = isAdmin
    ? {
        enabled: systemSettings.find((s: any) => s.key === 'whatsapp_enabled')?.value === 'true',
        provider: systemSettings.find((s: any) => s.key === 'whatsapp_provider')?.value || 'twilio',
        financePhone: systemSettings.find((s: any) => s.key === 'whatsapp_finance_phone')?.value || '',
        enablePending:
          systemSettings.find((s: any) => s.key === 'whatsapp_enable_payment_pending')?.value === 'true',
        enableApproved:
          systemSettings.find((s: any) => s.key === 'whatsapp_enable_payment_approved')?.value === 'true',
        enableRejected:
          systemSettings.find((s: any) => s.key === 'whatsapp_enable_payment_rejected')?.value === 'true',
        twilioAccountSid: systemSettings.find((s: any) => s.key === 'whatsapp_twilio_account_sid')?.value || '',
        twilioAuthToken: systemSettings.find((s: any) => s.key === 'whatsapp_twilio_auth_token')?.value || '',
        twilioWhatsappNumber:
          systemSettings.find((s: any) => s.key === 'whatsapp_twilio_number')?.value || '',
        messagebirdApiKey:
          systemSettings.find((s: any) => s.key === 'whatsapp_messagebird_api_key')?.value || '',
        metaAccessToken:
          systemSettings.find((s: any) => s.key === 'whatsapp_meta_access_token')?.value || '',
        metaPhoneNumberId:
          systemSettings.find((s: any) => s.key === 'whatsapp_meta_phone_number_id')?.value || '',
      }
    : null;

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Manage your profile, admissions, payments, notifications and portal content in one place."
      />

      <div className="grid items-start gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
        <nav
          aria-label="Settings sections"
          className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:sticky lg:top-6"
        >
          <p className="hidden px-2 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 lg:block">
            Settings menu
          </p>
          <div className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
            {visibleTabs.map((item) => {
              const Icon = item.icon;
              const isActive = item.id === activeTab.id;
              return (
                <Link
                  key={item.id}
                  href={`/dashboard/settings?tab=${item.id}`}
                  className={cn(
                    'flex shrink-0 items-start gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors lg:shrink',
                    isActive
                      ? 'bg-primary/5 text-primary ring-1 ring-primary/20'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  )}
                >
                  <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', isActive ? 'text-primary' : 'text-slate-400')} />
                  <span className="min-w-0">
                    <span className="block font-semibold">{item.label}</span>
                    <span className="hidden text-[11px] leading-snug text-slate-500 lg:block">
                      {item.description}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        </nav>

        <div className="min-w-0 space-y-5">
          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/5 text-primary">
              <ActiveIcon className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{activeTab.label}</h2>
              <p className="mt-0.5 text-sm text-slate-600">{activeTab.description}</p>
            </div>
          </div>

          {activeTab.id === 'general' && (
            <div className="grid items-start gap-6 xl:grid-cols-2">
              {isAdmin && admissionFormat && admissionYear !== null && (
                <div className="xl:col-span-2">
                  <AdmissionFormatCard
                    initialFormat={admissionFormat}
                    initialYear={admissionYear}
                    programs={programs}
                  />
                </div>
              )}

              <Card>
                <CardHeader>
                  <CardTitle>Your Profile</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-500">Name</span>
                    <span className="text-right font-medium">{profile?.full_name}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-500">Email</span>
                    <span className="text-right font-medium break-all">{profile?.email}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-500">Role</span>
                    <span className="font-medium capitalize">{profile?.role}</span>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Integrations</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 text-sm">
                  <div className="rounded-lg border border-slate-200 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-slate-900">Moodle LMS</p>
                        <p className="text-slate-500">lms.excellenceonlinecollege.com</p>
                      </div>
                      <a
                        href="https://lms.excellenceonlinecollege.com/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                      >
                        Open <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <p className="mt-3 text-slate-500">
                      Link students to their LMS username in the student profile to cross-reference
                      accounts.
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-200 p-4">
                    <p className="font-medium text-slate-900">Supabase</p>
                    <p className="text-slate-500">Database, authentication, and row-level security</p>
                  </div>

                  <div className="rounded-lg border border-slate-200 p-4">
                    <p className="font-medium text-slate-900">Vercel</p>
                    <p className="text-slate-500">Hosting and deployment platform</p>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {activeTab.id === 'payments' && isAdmin && (
            <div className="grid items-start gap-6 xl:grid-cols-2">
              {paymentSettings && (
                <PaymentSettingsCard
                  initialSettings={paymentSettings}
                  pesapalConfigured={pesapalConfigured}
                  pesapalMissingConfig={pesapalMissingConfig}
                  coopConfigured={coopConfigured}
                  coopMissingConfig={coopMissingConfig}
                />
              )}
              {retakeFeeSettings && (
                <RetakeFeeSettingsCard initialSettings={retakeFeeSettings} />
              )}
            </div>
          )}

          {activeTab.id === 'notifications' && isAdmin && (
            <div className="grid items-start gap-6 xl:grid-cols-2">
              {approvalNotificationSettings && (
                <ApprovalNotificationsCard initialSettings={approvalNotificationSettings} />
              )}
              <WhatsAppSettingsCard initialSettings={whatsappSettings || undefined} />
            </div>
          )}

          {activeTab.id === 'access' && isAdmin && (
            <div className="space-y-6">
              {recordingAccessSettings && (
                <RecordingAccessSettingsCard initialSettings={recordingAccessSettings} />
              )}
              {popupAdSettings && <PopupAdSettingsCard initialSettings={popupAdSettings} />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
