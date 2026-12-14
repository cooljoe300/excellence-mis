-- Approval notifications (WhatsApp + email)
-- Alerts approvers whenever an action needs review:
--   * student fee payment submissions
--   * manual admission payments
--   * student deregistration requests
--
-- The defaults keep alerts on; a channel is skipped until it is configured
-- (WhatsApp credentials/phone, or a Resend API key + recipients in Settings).
-- Settings can also be managed in Dashboard > Settings > Approval Notifications.

INSERT INTO public.system_settings(key, value)
VALUES
  ('notifications_approvals_enabled', 'true'),
  ('notifications_approvals_whatsapp_enabled', 'true'),
  ('notifications_approvals_email_enabled', 'true'),
  ('notifications_approvals_phone', ''),
  ('notifications_approvals_email_to', ''),
  ('notifications_approvals_email_from', '')
ON CONFLICT (key) DO NOTHING;
