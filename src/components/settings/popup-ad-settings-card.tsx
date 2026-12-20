'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Megaphone, RotateCcw, Save, Upload } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';
import { useToast } from '@/components/ui/toast';
import {
  getPopupAdSettings,
  savePopupAdSettings,
  uploadPopupAdImage,
} from '@/app/actions/popup-ad';
import {
  DEFAULT_POPUP_AD_ALT,
  DEFAULT_POPUP_AD_IMAGE,
  DEFAULT_POPUP_AD_LINK,
  POPUP_AD_MAX_BYTES,
  type PopupAdSettings,
} from '@/lib/popup-ad';

export function PopupAdSettingsCard({
  initialSettings,
}: {
  initialSettings: PopupAdSettings;
}) {
  const { success, error: toastError } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [settings, setSettings] = useState<PopupAdSettings>(initialSettings);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadedNote, setUploadedNote] = useState<string | null>(null);

  async function refreshSettings() {
    try {
      const fresh = await getPopupAdSettings();
      setSettings(fresh);
    } catch {
      // Keep the local state if the refresh fails.
    }
  }

  async function handleUpload(file: File | null) {
    if (!file) return;
    setUploadedNote(null);

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toastError('Popup image must be JPG, PNG, or WebP.');
      return;
    }
    if (file.size > POPUP_AD_MAX_BYTES) {
      toastError('Popup image must be 6 MB or smaller.');
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const result = await uploadPopupAdImage(formData);
      if ('error' in result) {
        toastError(result.error);
        return;
      }
      setSettings((current) => ({ ...current, imageUrl: result.url }));
      setUploadedNote('Image uploaded. Click Save settings to publish it on the website.');
      success('Popup image uploaded');
    } catch {
      toastError('Could not upload the popup image.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSave() {
    setSaving(true);
    setUploadedNote(null);
    try {
      const result = await savePopupAdSettings({
        enabled: settings.enabled,
        imageUrl: settings.imageUrl,
        linkUrl: settings.linkUrl,
        altText: settings.altText,
      });
      if ('error' in result) {
        toastError(result.error);
        return;
      }
      success(settings.enabled ? 'Popup ad saved and live' : 'Popup ad saved and disabled');
      await refreshSettings();
    } catch {
      toastError('Failed to save popup ad settings.');
    } finally {
      setSaving(false);
    }
  }

  function handleResetToDefault() {
    setSettings((current) => ({
      ...current,
      imageUrl: DEFAULT_POPUP_AD_IMAGE,
      linkUrl: DEFAULT_POPUP_AD_LINK,
      altText: DEFAULT_POPUP_AD_ALT,
    }));
    setUploadedNote('Default January 2027 flyer selected. Click Save settings to apply.');
  }

  const previewSrc = settings.imageUrl.trim();

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Megaphone className="h-5 w-5" />
          Popup Ad
          <span
            className={`ml-auto rounded-full px-2.5 py-0.5 text-xs font-medium ${
              settings.enabled
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {settings.enabled ? 'Active' : 'Disabled'}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <p className="text-sm text-slate-600">
          This promotion pops up when visitors open the public website. Upload a new flyer or paste an
          image URL, choose where clicking the image should take visitors, then save. The popup is
          shown once per browser session.
        </p>

        <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-700">Preview</p>
            <div className="flex aspect-square w-full max-w-[220px] items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              {previewSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewSrc}
                  alt="Popup ad preview"
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="px-3 text-center text-xs text-slate-400">
                  No image selected
                </span>
              )}
            </div>
            {settings.updatedAt && (
              <p className="text-[11px] text-slate-400">
                Last updated {new Date(settings.updatedAt).toLocaleString()}
              </p>
            )}
          </div>

          <div className="space-y-4">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(event) =>
                  setSettings({ ...settings, enabled: event.target.checked })
                }
                className="rounded"
              />
              <span>Show popup ad on the public website</span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(event) => handleUpload(event.target.files?.[0] ?? null)}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || saving}
              >
                {uploading ? (
                  <Upload className="h-4 w-4 animate-bounce" />
                ) : (
                  <ImagePlus className="h-4 w-4" />
                )}
                {uploading ? 'Uploading…' : 'Upload new image'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleResetToDefault}
                disabled={uploading || saving}
              >
                <RotateCcw className="h-4 w-4" />
                Use default flyer
              </Button>
              <span className="text-[11px] text-slate-500">
                JPG, PNG or WebP · max 6 MB · square works best
              </span>
            </div>

            {uploadedNote && <Alert variant="info">{uploadedNote}</Alert>}

            <Input
              label="Image URL"
              value={settings.imageUrl}
              onChange={(event) =>
                setSettings({ ...settings, imageUrl: event.target.value })
              }
              placeholder="/ads/january-2027-intake.webp or https://…"
            />

            <Input
              label="Click-through link (optional)"
              value={settings.linkUrl}
              onChange={(event) =>
                setSettings({ ...settings, linkUrl: event.target.value })
              }
              placeholder="/apply or https://…"
            />

            <Input
              label="Image description (alt text)"
              value={settings.altText}
              onChange={(event) =>
                setSettings({ ...settings, altText: event.target.value })
              }
              placeholder={DEFAULT_POPUP_AD_ALT}
            />

            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" onClick={handleSave} disabled={saving || uploading}>
                <Save className="h-4 w-4" />
                {saving ? 'Saving…' : 'Save settings'}
              </Button>
              {settings.enabled && previewSrc && (
                <a
                  href={previewSrc}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-blue-700 hover:underline"
                >
                  Open image in new tab
                </a>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
