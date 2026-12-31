-- ============================================================================
-- 088: Optional image for announcements
--
-- Staff can attach one image (JPG, PNG or WebP, up to 6 MB) when publishing
-- an announcement. Images are stored in the public "site-assets" bucket under
-- announcements/ and displayed in the dashboard list and the popup.
--
-- Reuses the bucket created by migration 075_popup_ad.sql; running this on a
-- fresh database also creates it. Safe to re-run.
-- ============================================================================

ALTER TABLE public.announcements
  ADD COLUMN IF NOT EXISTS image_url TEXT;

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
