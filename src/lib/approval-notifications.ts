import { createAdminClient } from '@/lib/supabase/admin';
import {
  createWhatsAppService,
  normalizePhoneNumber,
  type NotificationResult,
} from '@/lib/whatsapp-service';

/**
 * Shared notifier for anything that needs a human approval.
 *
 * Sends the alert to the configured approver over WhatsApp and email, with a
 * link straight to the queue where the action can be approved. Missing
 * configuration never blocks the underlying action — each channel is skipped
 * and reported instead.
 */

export const APPROVAL_NOTIFICATION_KEYS = {
  enabled: 'notifications_approvals_enabled',
  whatsappEnabled: 'notifications_approvals_whatsapp_enabled',
  emailEnabled: 'notifications_approvals_email_enabled',
  telegramEnabled: 'notifications_approvals_telegram_enabled',
  phone: 'notifications_approvals_phone',
  emailTo: 'notifications_approvals_email_to',
  emailFrom: 'notifications_approvals_email_from',
  resendApiKey: 'notifications_resend_api_key',
  telegramBotToken: 'notifications_approvals_telegram_bot_token',
  telegramChatId: 'notifications_approvals_telegram_chat_id',
} as const;

const WHATSAPP_KEYS = [
  'whatsapp_enabled',
  'whatsapp_provider',
  'whatsapp_finance_phone',
  'whatsapp_enable_payment_pending',
  'whatsapp_twilio_account_sid',
  'whatsapp_twilio_auth_token',
  'whatsapp_twilio_number',
  'whatsapp_messagebird_api_key',
  'whatsapp_meta_access_token',
  'whatsapp_meta_phone_number_id',
] as const;

const FALLBACK_APP_URL = 'https://excellence-mis.vercel.app';

export type ApprovalNotificationKind =
  | 'fee_payment'
  | 'admission_payment'
  | 'deregistration'
  | 'test';

export interface ApprovalDetail {
  label: string;
  value: string;
}

export interface ApprovalNotificationPayload {
  kind: ApprovalNotificationKind;
  title: string;
  summary: string;
  details?: ApprovalDetail[];
  /** Dashboard-relative path, e.g. /dashboard/fees?submission=... */
  linkPath: string;
  /** When provided, the WhatsApp send is logged against this payment. */
  paymentId?: string;
  studentId?: string;
}

export interface ChannelResult {
  attempted: boolean;
  success: boolean;
  skippedReason?: string;
  error?: string;
}

export interface ApprovalNotificationResult {
  whatsapp: ChannelResult;
  email: ChannelResult;
  telegram: ChannelResult;
}

export interface ApprovalNotificationSettings {
  enabled: boolean;
  whatsappEnabled: boolean;
  emailEnabled: boolean;
  telegramEnabled: boolean;
  phone: string;
  emailTo: string;
  emailFrom: string;
  resendApiKey: string;
  whatsappProvider: string;
  whatsappFinancePhone: string;
  whatsappConfigured: boolean;
  telegramBotToken: string;
  telegramChatId: string;
}

type SettingsRow = { key: string; value: string | null };

function valueOf(rows: SettingsRow[], key: string): string {
  return rows.find((row) => row.key === key)?.value ?? '';
}

function isTruthy(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return value === 'true';
}

function appBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return FALLBACK_APP_URL;
}

export function buildApprovalLink(linkPath: string): string {
  const path = linkPath.startsWith('/') ? linkPath : `/${linkPath}`;
  return `${appBaseUrl()}${path}`;
}

export function parseEmailRecipients(raw: string): string[] {
  const seen = new Set<string>();
  return raw
    .split(/[,;\s]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entry))
    .filter((entry) => {
      if (seen.has(entry)) return false;
      seen.add(entry);
      return true;
    })
    .slice(0, 10);
}

function settingsFromRows(rows: SettingsRow[]): ApprovalNotificationSettings {
  const provider = valueOf(rows, 'whatsapp_provider') || 'twilio';
  const financePhone =
    valueOf(rows, 'notifications_approvals_phone') || valueOf(rows, 'whatsapp_finance_phone');

  return {
    enabled: isTruthy(valueOf(rows, APPROVAL_NOTIFICATION_KEYS.enabled), true),
    whatsappEnabled: isTruthy(valueOf(rows, APPROVAL_NOTIFICATION_KEYS.whatsappEnabled), true),
    emailEnabled: isTruthy(valueOf(rows, APPROVAL_NOTIFICATION_KEYS.emailEnabled), true),
    telegramEnabled: isTruthy(valueOf(rows, APPROVAL_NOTIFICATION_KEYS.telegramEnabled), true),
    phone: financePhone,
    emailTo: valueOf(rows, APPROVAL_NOTIFICATION_KEYS.emailTo),
    emailFrom: valueOf(rows, APPROVAL_NOTIFICATION_KEYS.emailFrom),
    resendApiKey:
      valueOf(rows, APPROVAL_NOTIFICATION_KEYS.resendApiKey) || process.env.RESEND_API_KEY || '',
    whatsappProvider: provider,
    whatsappFinancePhone: financePhone,
    whatsappConfigured: Boolean(
      valueOf(rows, 'whatsapp_enabled') === 'true' &&
        (provider === 'twilio'
          ? valueOf(rows, 'whatsapp_twilio_account_sid') &&
            valueOf(rows, 'whatsapp_twilio_auth_token') &&
            valueOf(rows, 'whatsapp_twilio_number')
          : provider === 'messagebird'
            ? valueOf(rows, 'whatsapp_messagebird_api_key')
            : valueOf(rows, 'whatsapp_meta_access_token') &&
              valueOf(rows, 'whatsapp_meta_phone_number_id'))
    ),
    telegramBotToken: valueOf(rows, APPROVAL_NOTIFICATION_KEYS.telegramBotToken),
    telegramChatId: valueOf(rows, APPROVAL_NOTIFICATION_KEYS.telegramChatId),
  };
}

/** Loads the full notification configuration with the service-role client. */
export async function loadApprovalNotificationSettings(): Promise<ApprovalNotificationSettings> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from('system_settings')
    .select('key, value')
    .in('key', [...Object.values(APPROVAL_NOTIFICATION_KEYS), ...WHATSAPP_KEYS]);

  if (error) {
    console.error('[approval-notifications] Could not load settings:', error);
  }

  return settingsFromRows((data ?? []) as SettingsRow[]);
}

function whatsappCredentials(rows: SettingsRow[]) {
  return {
    twilioAccountSid: valueOf(rows, 'whatsapp_twilio_account_sid') || undefined,
    twilioAuthToken: valueOf(rows, 'whatsapp_twilio_auth_token') || undefined,
    twilioWhatsappNumber: valueOf(rows, 'whatsapp_twilio_number') || undefined,
    messagebirdApiKey: valueOf(rows, 'whatsapp_messagebird_api_key') || undefined,
    metaAccessToken: valueOf(rows, 'whatsapp_meta_access_token') || undefined,
    metaPhoneNumberId: valueOf(rows, 'whatsapp_meta_phone_number_id') || undefined,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function approvalSubject(payload: ApprovalNotificationPayload): string {
  return `[Approval required] ${payload.title}`;
}

function approvalText(payload: ApprovalNotificationPayload, link: string): string {
  const lines = [
    'VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
    '',
    'Approval required',
    payload.title,
    '',
    payload.summary,
  ];

  for (const detail of payload.details ?? []) {
    lines.push(`${detail.label}: ${detail.value}`);
  }

  lines.push('', `Review and approve: ${link}`, '', 'This is an automated message from the college MIS.');
  return lines.join('\n');
}

function approvalHtml(payload: ApprovalNotificationPayload, link: string): string {
  const rows = (payload.details ?? [])
    .map(
      (detail) => `
        <tr>
          <td style="padding:6px 12px 6px 0;color:#64748b;font-size:13px;white-space:nowrap;">${escapeHtml(
            detail.label
          )}</td>
          <td style="padding:6px 0;color:#0f172a;font-size:13px;font-weight:600;">${escapeHtml(
            detail.value
          )}</td>
        </tr>`
    )
    .join('');

  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
            <tr>
              <td style="background:#0f172a;padding:18px 24px;color:#ffffff;">
                <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#cbd5e1;">Virtual &amp; Leadership Excellence Professionals Ltd</div>
                <div style="font-size:20px;font-weight:700;margin-top:4px;">Approval required</div>
              </td>
            </tr>
            <tr>
              <td style="padding:24px;">
                <div style="font-size:16px;font-weight:700;color:#0f172a;margin-bottom:8px;">${escapeHtml(
                  payload.title
                )}</div>
                <p style="margin:0 0 16px;color:#334155;font-size:14px;line-height:1.6;">${escapeHtml(
                  payload.summary
                )}</p>
                ${rows ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:20px;">${rows}</table>` : ''}
                <a href="${escapeHtml(link)}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:11px 20px;border-radius:8px;">Review and approve</a>
                <p style="margin:20px 0 0;color:#64748b;font-size:12px;line-height:1.6;">If the button does not work, open this link:<br /><a href="${escapeHtml(
                  link
                )}" style="color:#2563eb;word-break:break-all;">${escapeHtml(link)}</a></p>
              </td>
            </tr>
            <tr>
              <td style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;color:#94a3b8;font-size:11px;">
                Automated message from the college Management Information System.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

async function sendApprovalWhatsApp(
  payload: ApprovalNotificationPayload,
  settings: ApprovalNotificationSettings,
  rows: SettingsRow[],
  link: string,
  force: boolean
): Promise<ChannelResult> {
  const whatsappMasterEnabled = valueOf(rows, 'whatsapp_enabled') === 'true';
  const paymentPendingEnabled =
    valueOf(rows, 'whatsapp_enable_payment_pending') !== 'false';

  if (!force) {
    if (!settings.whatsappEnabled) {
      return { attempted: false, success: false, skippedReason: 'Approval WhatsApp alerts are turned off.' };
    }
    if (!whatsappMasterEnabled) {
      return { attempted: false, success: false, skippedReason: 'WhatsApp notifications are turned off.' };
    }
    if (payload.kind === 'fee_payment' && !paymentPendingEnabled) {
      return {
        attempted: false,
        success: false,
        skippedReason: 'Payment pending WhatsApp notifications are turned off.',
      };
    }
  }

  if (!settings.phone) {
    return {
      attempted: false,
      success: false,
      skippedReason: 'No approver phone number is configured.',
    };
  }

  const service = createWhatsAppService(whatsappCredentials(rows), settings.whatsappProvider);
  let result: NotificationResult;
  try {
    result = await service.sendApprovalRequiredNotification({
      recipientPhone: settings.phone,
      templateName: 'approval_required',
      templateData: {
        title: payload.title,
        summary: payload.summary,
        details: (payload.details ?? [])
          .map((detail) => `${detail.label}: ${detail.value}`)
          .join('\n'),
        review_link: link,
      },
    });
  } catch (error) {
    result = {
      success: false,
      error: error instanceof Error ? error.message : 'WhatsApp send failed.',
    };
  }

  if (payload.paymentId && payload.studentId) {
    try {
      const admin = createAdminClient();
      const { error: logError } = await admin.from('whatsapp_notifications').insert({
        payment_id: payload.paymentId,
        student_id: payload.studentId,
        recipient_phone: normalizePhoneNumber(settings.phone),
        notification_type: 'PAYMENT_PENDING_APPROVAL',
        template_name: 'approval_required',
        provider: settings.whatsappProvider || 'twilio',
        status: result.success ? 'sent' : 'failed',
        provider_message_id: result.messageId ?? null,
        sent_at: result.success ? new Date().toISOString() : null,
        failure_reason: result.error ?? null,
        retry_count: 0,
      });
      if (logError) {
        console.error('[approval-notifications] Could not log WhatsApp send:', logError);
      }
    } catch (error) {
      console.error('[approval-notifications] Could not log WhatsApp send:', error);
    }
  }

  return {
    attempted: true,
    success: result.success,
    error: result.error,
  };
}

async function sendApprovalEmail(
  payload: ApprovalNotificationPayload,
  settings: ApprovalNotificationSettings,
  link: string,
  force: boolean
): Promise<ChannelResult> {
  if (!force && !settings.emailEnabled) {
    return { attempted: false, success: false, skippedReason: 'Approval email alerts are turned off.' };
  }

  const apiKey = settings.resendApiKey;
  if (!apiKey) {
    return {
      attempted: false,
      success: false,
      skippedReason: 'Email is not configured yet (add a Resend API key in Settings).',
    };
  }

  const recipients = parseEmailRecipients(
    settings.emailTo || process.env.APPROVAL_NOTIFICATION_EMAIL || ''
  );
  if (recipients.length === 0) {
    return {
      attempted: false,
      success: false,
      skippedReason: 'No approval email recipients are configured.',
    };
  }

  const from =
    settings.emailFrom ||
    process.env.APPROVAL_EMAIL_FROM ||
    'Excellence College <onboarding@resend.dev>';

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: recipients,
        subject: approvalSubject(payload),
        text: approvalText(payload, link),
        html: approvalHtml(payload, link),
      }),
    });

    if (!response.ok) {
      let message = `Email provider returned ${response.status}.`;
      try {
        const body = (await response.json()) as { message?: string; error?: string };
        message = body.message || body.error || message;
      } catch {
        // Keep the status-based message.
      }
      return { attempted: true, success: false, error: message };
    }

    return { attempted: true, success: true };
  } catch (error) {
    return {
      attempted: true,
      success: false,
      error: error instanceof Error ? error.message : 'Email send failed.',
    };
  }
}

async function sendApprovalTelegram(
  payload: ApprovalNotificationPayload,
  settings: ApprovalNotificationSettings,
  link: string,
  force: boolean
): Promise<ChannelResult> {
  if (!force && !settings.telegramEnabled) {
    return {
      attempted: false,
      success: false,
      skippedReason: 'Approval Telegram alerts are turned off.',
    };
  }

  if (!settings.telegramBotToken || !settings.telegramChatId) {
    return {
      attempted: false,
      success: false,
      skippedReason: 'Telegram is not configured yet (add a bot token and chat ID in Settings).',
    };
  }

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${settings.telegramBotToken}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: settings.telegramChatId,
          text: approvalText(payload, link),
          disable_web_page_preview: true,
        }),
      }
    );

    const body = (await response.json().catch(() => null)) as
      | { ok?: boolean; description?: string }
      | null;

    if (!response.ok || body?.ok === false) {
      return {
        attempted: true,
        success: false,
        error: body?.description || `Telegram returned ${response.status}.`,
      };
    }

    return { attempted: true, success: true };
  } catch (error) {
    return {
      attempted: true,
      success: false,
      error: error instanceof Error ? error.message : 'Telegram send failed.',
    };
  }
}

/**
 * Notifies approvers over WhatsApp, email and Telegram. Never throws, so callers can
 * record the action first and treat notification problems as non-fatal.
 */
export async function notifyApprovers(
  payload: ApprovalNotificationPayload,
  options: { force?: boolean } = {}
): Promise<ApprovalNotificationResult> {
  const skipped: ChannelResult = {
    attempted: false,
    success: false,
    skippedReason: 'Notifications are unavailable.',
  };

  let settings: ApprovalNotificationSettings;
  let rows: SettingsRow[];
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('system_settings')
      .select('key, value')
      .in('key', [...Object.values(APPROVAL_NOTIFICATION_KEYS), ...WHATSAPP_KEYS]);

    if (error) throw error;
    rows = (data ?? []) as SettingsRow[];
    settings = settingsFromRows(rows);
  } catch (error) {
    console.error('[approval-notifications] Settings unavailable:', error);
    return { whatsapp: skipped, email: skipped, telegram: skipped };
  }

  if (!settings.enabled && !options.force) {
    const off: ChannelResult = {
      attempted: false,
      success: false,
      skippedReason: 'Approval notifications are turned off.',
    };
    return { whatsapp: off, email: off, telegram: off };
  }

  const link = buildApprovalLink(payload.linkPath);
  const [whatsapp, email, telegram] = await Promise.all([
    sendApprovalWhatsApp(payload, settings, rows, link, Boolean(options.force)),
    sendApprovalEmail(payload, settings, link, Boolean(options.force)),
    sendApprovalTelegram(payload, settings, link, Boolean(options.force)),
  ]);

  return { whatsapp, email, telegram };
}
