-- Free long-term approval alerts via Telegram (in addition to WhatsApp + email).
-- A channel is skipped until it is configured (bot token + chat ID in Settings).
-- The defaults keep Telegram alerts on.

INSERT INTO public.system_settings(key, value)
VALUES
  ('notifications_approvals_telegram_enabled', 'true'),
  ('notifications_approvals_telegram_bot_token', ''),
  ('notifications_approvals_telegram_chat_id', '')
ON CONFLICT (key) DO NOTHING;
