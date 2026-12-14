'use server';

import { revalidatePath } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserRole } from '@/lib/auth';
import {
  APPROVAL_NOTIFICATION_KEYS,
  buildApprovalLink,
  loadApprovalNotificationSettings,
  notifyApprovers,
  parseEmailRecipients,
  type ApprovalNotificationResult,
} from '@/lib/approval-notifications';
import { normalizePhoneNumber } from '@/lib/whatsapp-service';

async function requireAdmin() {
  const role = await getCurrentUserRole();
  if (role !== 'superadmin' && role !== 'admin') {
    return { error: 'Only administrators can manage approval notifications.' as const };
  }
  return {};
}

export interface ApprovalNotificationSettingsView {
  enabled: boolean;
  whatsappEnabled: boolean;
  emailEnabled: boolean;
  telegramEnabled: boolean;
  phone: string;
  emailTo: string;
  emailFrom: string;
  emailConfigured: boolean;
  whatsappConfigured: boolean;
  telegramChatId: string;
  telegramConfigured: boolean;
}

export async function getApprovalNotificationSettings(): Promise<ApprovalNotificationSettingsView> {
  try {
    const settings = await loadApprovalNotificationSettings();
    return {
      enabled: settings.enabled,
      whatsappEnabled: settings.whatsappEnabled,
      emailEnabled: settings.emailEnabled,
      telegramEnabled: settings.telegramEnabled,
      phone: settings.phone,
      emailTo: settings.emailTo,
      emailFrom: settings.emailFrom,
      emailConfigured: Boolean(settings.resendApiKey),
      whatsappConfigured: settings.whatsappConfigured,
      telegramChatId: settings.telegramChatId,
      telegramConfigured: Boolean(settings.telegramBotToken),
    };
  } catch (error) {
    console.error('[approval-notifications] Could not load settings:', error);
    return {
      enabled: true,
      whatsappEnabled: true,
      emailEnabled: true,
      telegramEnabled: true,
      phone: '',
      emailTo: '',
      emailFrom: '',
      emailConfigured: false,
      whatsappConfigured: false,
      telegramChatId: '',
      telegramConfigured: false,
    };
  }
}

export async function saveApprovalNotificationSettings(input: {
  enabled: boolean;
  whatsappEnabled: boolean;
  emailEnabled: boolean;
  telegramEnabled: boolean;
  phone: string;
  emailTo: string;
  emailFrom: string;
  resendApiKey?: string;
  telegramChatId: string;
  telegramBotToken?: string;
}): Promise<{ success: true } | { error: string }> {
  const guard = await requireAdmin();
  if (guard.error) return { error: guard.error };

  const phone = input.phone.trim();
  if (phone) {
    const normalized = normalizePhoneNumber(phone);
    if (!/^\d{9,15}$/.test(normalized)) {
      return { error: 'Enter a valid WhatsApp number, e.g. 254712345678.' };
    }
  }

  const emailTo = input.emailTo.trim();
  if (emailTo && parseEmailRecipients(emailTo).length === 0) {
    return { error: 'Enter at least one valid email address.' };
  }

  const emailFrom = input.emailFrom.trim();
  if (emailFrom && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailFrom.replace(/^.*<|>.*$/g, ''))) {
    return { error: 'Enter a valid sender address, e.g. College <alerts@example.com>.' };
  }

  const telegramChatId = input.telegramChatId.trim();
  if (telegramChatId && !/^(-?\d+|@[A-Za-z0-9_]{5,})$/.test(telegramChatId)) {
    return { error: 'Enter a valid Telegram chat ID (e.g. 123456789 or -1001234567890).' };
  }

  const rows: Array<{ key: string; value: string }> = [
    { key: APPROVAL_NOTIFICATION_KEYS.enabled, value: input.enabled ? 'true' : 'false' },
    {
      key: APPROVAL_NOTIFICATION_KEYS.whatsappEnabled,
      value: input.whatsappEnabled ? 'true' : 'false',
    },
    {
      key: APPROVAL_NOTIFICATION_KEYS.emailEnabled,
      value: input.emailEnabled ? 'true' : 'false',
    },
    {
      key: APPROVAL_NOTIFICATION_KEYS.telegramEnabled,
      value: input.telegramEnabled ? 'true' : 'false',
    },
    { key: APPROVAL_NOTIFICATION_KEYS.phone, value: phone ? normalizePhoneNumber(phone) : '' },
    {
      key: APPROVAL_NOTIFICATION_KEYS.emailTo,
      value: parseEmailRecipients(emailTo).join(', '),
    },
    { key: APPROVAL_NOTIFICATION_KEYS.emailFrom, value: emailFrom },
    { key: APPROVAL_NOTIFICATION_KEYS.telegramChatId, value: telegramChatId },
  ];

  const apiKey = input.resendApiKey?.trim();
  if (apiKey) {
    rows.push({ key: APPROVAL_NOTIFICATION_KEYS.resendApiKey, value: apiKey });
  }

  const botToken = input.telegramBotToken?.trim();
  if (botToken) {
    rows.push({ key: APPROVAL_NOTIFICATION_KEYS.telegramBotToken, value: botToken });
  }

  try {
    const admin = createAdminClient();
    const { error } = await admin.from('system_settings').upsert(rows, { onConflict: 'key' });
    if (error) return { error: error.message };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Could not save notification settings.',
    };
  }

  revalidatePath('/dashboard/settings');
  return { success: true };
}

export interface TestApprovalNotificationResult extends ApprovalNotificationResult {
  link: string;
}

export async function sendTestApprovalNotification(): Promise<
  { success: true; result: TestApprovalNotificationResult } | { error: string }
> {
  const guard = await requireAdmin();
  if (guard.error) return { error: guard.error };

  const result = await notifyApprovers(
    {
      kind: 'test',
      title: 'Test approval alert',
      summary:
        'This is a test from Settings. If you received this on WhatsApp, Telegram or email, approval alerts are working.',
      details: [
        { label: 'Sent', value: new Date().toLocaleString('en-GB') },
        { label: 'Source', value: 'College MIS settings' },
      ],
      linkPath: '/dashboard/settings',
    },
    { force: true }
  );

  return { success: true, result: { ...result, link: buildApprovalLink('/dashboard/settings') } };
}
