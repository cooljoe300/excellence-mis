-- Admin-managed popup ad shown when the public site is accessed.
-- Default promotion: January 2027 intake flyer bundled at /ads/january-2027-intake.webp

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'site-assets',
  'site-assets',
  true,
  6291456,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

INSERT INTO public.system_settings(key, value)
VALUES
  ('popup_ad_enabled', 'true'),
  ('popup_ad_image_url', '/ads/january-2027-intake.webp'),
  ('popup_ad_link_url', '/apply'),
  ('popup_ad_alt_text', 'January 2027 Intake Now Open — apply today')
ON CONFLICT (key) DO NOTHING;
