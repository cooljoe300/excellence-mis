-- Show the Co-op Bank till (paybill 400200, account 1224697) in manual payment
-- instructions and keep M-Pesa STK push enabled. Custom admin values are kept;
-- only untouched defaults are replaced.

INSERT INTO public.system_settings AS s (key, value)
VALUES ('mpesa_paybill', '400200')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
WHERE s.value IN ('247247', '');

INSERT INTO public.system_settings (key, value)
VALUES ('mpesa_paybill_account', '1224697')
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.system_settings AS s (key, value)
VALUES ('mpesa_account_label', 'Use account number 1224697')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
WHERE s.value ILIKE '%admission number%';

INSERT INTO public.system_settings (key, value)
VALUES ('mpesa_stk_enabled', 'true')
ON CONFLICT (key) DO UPDATE SET value = 'true';
