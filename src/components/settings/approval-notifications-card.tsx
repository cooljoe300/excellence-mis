'use client';

import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';
import { useToast } from '@/components/ui/toast';
import {
  getApprovalNotificationSettings,
  saveApprovalNotificationSettings,
  sendTestApprovalNotification,
  type ApprovalNotificationSettingsView,
  type TestApprovalNotificationResult,
} from '@/app/actions/approval-notifications';
import { Bell, CheckCircle2, Mail, MessageCircle, MessageSquare, Send, XCircle } from 'lucide-react';

function channelMessage(result: TestApprovalNotificationResult) {
  const parts: string[] = [];
  for (const [channel, value] of [
    ['WhatsApp', result.whatsapp],
    ['Email', result.email],
    ['Telegram', result.telegram],
  ] as const) {
    if (value.success) {
      parts.push(`${channel}: sent`);
    } else if (value.skippedReason) {
      parts.push(`${channel}: skipped — ${value.skippedReason}`);
    } else {
      parts.push(`${channel}: failed — ${value.error ?? 'unknown error'}`);
    }
  }
  return parts.join(' · ');
}

export function ApprovalNotificationsCard({
  initialSettings,
}: {
  initialSettings: ApprovalNotificationSettingsView;
}) {
  const { success, error: toastError } = useToast();
  const [loading, setLoading] = useState(false);
  const [settings, setSettings] = useState(initialSettings);
  const [resendApiKey, setResendApiKey] = useState('');
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  async function handleSave() {
    setLoading(true);
    setTestResult(null);
    try {
      const result = await saveApprovalNotificationSettings({
        enabled: settings.enabled,
        whatsappEnabled: settings.whatsappEnabled,
        emailEnabled: settings.emailEnabled,
        telegramEnabled: settings.telegramEnabled,
        phone: settings.phone,
        emailTo: settings.emailTo,
        emailFrom: settings.emailFrom,
        resendApiKey: resendApiKey || undefined,
        telegramChatId: settings.telegramChatId,
        telegramBotToken: telegramBotToken || undefined,
      });

      if ('error' in result) {
        toastError(result.error);
        return;
      }

      success('Approval notification settings saved');
      setResendApiKey('');
      setTelegramBotToken('');
      const refreshed = await getApprovalNotificationSettings();
      setSettings(refreshed);
    } catch {
      toastError('Failed to save settings');
    } finally {
      setLoading(false);
    }
  }

  async function handleTest() {
    setLoading(true);
    setTestResult(null);
    try {
      const result = await sendTestApprovalNotification();
      if ('error' in result) {
        setTestResult({ ok: false, message: result.error });
        return;
      }
      const message = channelMessage(result.result);
      const ok =
        result.result.whatsapp.success ||
        result.result.email.success ||
        result.result.telegram.success;
      setTestResult({ ok, message });
      if (ok) {
        success('Test alert processed');
      } else {
        toastError('Test alert could not be delivered');
      }
    } catch {
      setTestResult({ ok: false, message: 'Failed to send the test alert.' });
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bell className="h-5 w-5" />
          Approval Notifications
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-slate-600">
          When something needs approval — fee payments, admission payments or deregistration requests —
          the approver gets a WhatsApp message, a Telegram message and an email with a link straight to
          the approval queue. Email (Resend free tier) and Telegram (free bot API) work long-term for
          free.
        </p>

        <div className="flex flex-wrap gap-4 text-sm">
          <div className="flex items-center gap-2">
            {settings.whatsappConfigured ? (
              <span className="flex items-center gap-1 text-emerald-600">
                <CheckCircle2 className="h-4 w-4" /> WhatsApp ready
              </span>
            ) : (
              <span className="flex items-center gap-1 text-amber-600">
                <XCircle className="h-4 w-4" /> WhatsApp not configured
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {settings.emailConfigured ? (
              <span className="flex items-center gap-1 text-emerald-600">
                <CheckCircle2 className="h-4 w-4" /> Email ready
              </span>
            ) : (
              <span className="flex items-center gap-1 text-amber-600">
                <XCircle className="h-4 w-4" /> Email not configured
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {settings.telegramConfigured && settings.telegramChatId.trim() ? (
              <span className="flex items-center gap-1 text-emerald-600">
                <CheckCircle2 className="h-4 w-4" /> Telegram ready
              </span>
            ) : (
              <span className="flex items-center gap-1 text-amber-600">
                <XCircle className="h-4 w-4" /> Telegram not configured
              </span>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
              className="rounded"
            />
            <span>Send approval alerts</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.whatsappEnabled}
              onChange={(e) => setSettings({ ...settings, whatsappEnabled: e.target.checked })}
              className="rounded"
            />
            <span>By WhatsApp</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.emailEnabled}
              onChange={(e) => setSettings({ ...settings, emailEnabled: e.target.checked })}
              className="rounded"
            />
            <span>By email</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.telegramEnabled}
              onChange={(e) => setSettings({ ...settings, telegramEnabled: e.target.checked })}
              className="rounded"
            />
            <span>By Telegram (free unlimited alerts)</span>
          </label>
        </div>

        <div className="space-y-3 border-t pt-3">
          <p className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <MessageCircle className="h-4 w-4" /> WhatsApp
          </p>
          <Input
            label="Approver WhatsApp number"
            value={settings.phone}
            onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
            placeholder="254712345678"
          />
          <p className="text-xs text-slate-500">
            Leave blank to use the Finance WhatsApp number from the settings above.
          </p>
        </div>

        <div className="space-y-3 border-t pt-3">
          <p className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <Mail className="h-4 w-4" /> Email
          </p>
          <Input
            label="Send approval emails to"
            value={settings.emailTo}
            onChange={(e) => setSettings({ ...settings, emailTo: e.target.value })}
            placeholder="finance@example.com, admissions@example.com"
          />
          <p className="text-xs text-slate-500">Separate multiple addresses with commas.</p>
          <Input
            label="Sender address"
            value={settings.emailFrom}
            onChange={(e) => setSettings({ ...settings, emailFrom: e.target.value })}
            placeholder="Excellence College <alerts@yourdomain.com>"
          />
          <Input
            label="Resend API key"
            type="password"
            value={resendApiKey}
            onChange={(e) => setResendApiKey(e.target.value)}
            placeholder={settings.emailConfigured ? '•••••••• (already configured)' : 're_...'}
          />
          <p className="text-xs text-slate-500">
            Create a free key at resend.com and verify the sender domain. The key is stored in the
            database, not in the browser.
          </p>
        </div>

        <div className="space-y-3 border-t pt-3">
          <p className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <MessageSquare className="h-4 w-4" /> Telegram
          </p>
          <Input
            label="Telegram chat ID"
            value={settings.telegramChatId}
            onChange={(e) => setSettings({ ...settings, telegramChatId: e.target.value })}
            placeholder="123456789 or -1001234567890"
          />
          <Input
            label="Telegram bot token"
            type="password"
            value={telegramBotToken}
            onChange={(e) => setTelegramBotToken(e.target.value)}
            placeholder={settings.telegramConfigured ? '•••••••• (already configured)' : '123456:ABC...'}
          />
          <p className="text-xs text-slate-500">
            Free forever. Create a bot with @BotFather in Telegram to get a token, send any message to
            the bot, then get your numeric chat ID from @userinfobot. The token is stored in the
            database, not in the browser.
          </p>
        </div>

        <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row">
          <Button onClick={handleSave} disabled={loading} className="flex-1">
            {loading ? 'Saving...' : 'Save Settings'}
          </Button>
          <Button variant="secondary" onClick={handleTest} disabled={loading} className="flex-1">
            <Send className="h-4 w-4 mr-2" />
            {loading ? 'Sending...' : 'Send Test Alert'}
          </Button>
        </div>

        {testResult && (
          <Alert variant={testResult.ok ? 'success' : 'error'}>{testResult.message}</Alert>
        )}
      </CardContent>
    </Card>
  );
}
