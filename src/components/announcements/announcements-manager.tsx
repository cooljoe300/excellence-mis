'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ImagePlus,
  Info,
  Loader2,
  Megaphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  createAnnouncement,
  deleteAnnouncement,
  getAnnouncements,
  setAnnouncementActive,
  uploadAnnouncementImage,
  type Announcement,
  type AnnouncementAudience,
  type AnnouncementType,
} from '@/app/actions/announcements';
import {
  ANNOUNCEMENT_IMAGE_MAX_BYTES,
  validateAnnouncementImage,
} from '@/lib/announcement-image';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

const typeStyles: Record<AnnouncementType, string> = {
  info: 'bg-blue-100 text-blue-700',
  success: 'bg-emerald-100 text-emerald-700',
  warning: 'bg-amber-100 text-amber-700',
  error: 'bg-red-100 text-red-700',
  system: 'bg-slate-100 text-slate-700',
};

const typeIcons = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
  system: Megaphone,
};

function audienceLabel(targetRoles: string[]) {
  if (targetRoles.length >= 5) return 'Everyone';
  if (targetRoles.length === 1 && targetRoles[0] === 'student') return 'Students';
  return 'Staff';
}

export function AnnouncementsManager({
  initialAnnouncements,
}: {
  initialAnnouncements: Announcement[];
}) {
  const [announcements, setAnnouncements] = useState(initialAnnouncements);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [type, setType] = useState<AnnouncementType>('info');
  const [audience, setAudience] = useState<AnnouncementAudience>('students');
  const [expiresAt, setExpiresAt] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Announcement | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function refreshList() {
    const updated = await getAnnouncements();
    setAnnouncements(updated);
  }

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  function handleImageSelect(file: File | null) {
    if (!file) return;
    const validation = validateAnnouncementImage(file);
    if (validation) {
      setError(validation);
      if (imageInputRef.current) imageInputRef.current.value = '';
      return;
    }
    setError(null);
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  }

  function clearImage() {
    setImageFile(null);
    setImagePreview(null);
    if (imageInputRef.current) imageInputRef.current.value = '';
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    let imageUrl: string | null = null;
    if (imageFile) {
      const uploadData = new FormData();
      uploadData.append('file', imageFile);
      const uploadResult = await uploadAnnouncementImage(uploadData);
      if ('error' in uploadResult) {
        setError(uploadResult.error);
        setSubmitting(false);
        return;
      }
      imageUrl = uploadResult.url;
    }

    const result = await createAnnouncement({
      title,
      message,
      imageUrl,
      type,
      audience,
      expiresAt,
    });

    if (!result.success) {
      setError(result.error ?? 'Could not publish the announcement.');
      setSubmitting(false);
      return;
    }

    setTitle('');
    setMessage('');
    setType('info');
    setAudience('students');
    setExpiresAt('');
    clearImage();
    setSuccess('Announcement published. It will pop up for the selected audience at their next page load.');
    await refreshList();
    setSubmitting(false);
  }

  async function handleToggle(announcement: Announcement) {
    setBusyId(announcement.id);
    const result = await setAnnouncementActive(announcement.id, !announcement.active);
    if (result.success) {
      setAnnouncements((current) =>
        current.map((item) =>
          item.id === announcement.id ? { ...item, active: !item.active } : item
        )
      );
    } else {
      setError(result.error ?? 'Could not update the announcement.');
    }
    setBusyId(null);
  }

  async function handleDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setError(null);

    const result = await deleteAnnouncement(pendingDelete.id);
    if (result.success) {
      setAnnouncements((current) => current.filter((item) => item.id !== pendingDelete.id));
      setPendingDelete(null);
    } else {
      setError(result.error ?? 'Could not delete the announcement.');
    }
    setDeleting(false);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <Card className="order-2 lg:order-1">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Megaphone className="h-5 w-5 text-primary" />
            Published Announcements
          </CardTitle>
        </CardHeader>
        <CardContent>
          {announcements.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No announcements yet. Publish one to greet users when they log in.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {announcements.map((announcement) => {
                const Icon = typeIcons[announcement.type] || Info;
                const isBusy = busyId === announcement.id;

                return (
                  <div key={announcement.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-900">
                            {announcement.title}
                          </h3>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${
                              typeStyles[announcement.type] || typeStyles.info
                            }`}
                          >
                            <Icon className="h-3 w-3" />
                            {announcement.type}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            {audienceLabel(announcement.target_roles)}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                              announcement.active
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {announcement.active ? 'Active' : 'Paused'}
                          </span>
                        </div>
                        <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm text-slate-600">
                          {announcement.message}
                        </p>
                        {announcement.image_url && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={announcement.image_url}
                            alt={`Image for ${announcement.title}`}
                            loading="lazy"
                            className="mt-2 h-28 w-full max-w-xs rounded-lg border border-slate-200 bg-slate-50 object-cover"
                          />
                        )}
                        <p className="mt-2 text-xs text-slate-400">
                          Published{' '}
                          {new Date(announcement.publish_at).toLocaleDateString(undefined, {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                          {announcement.expires_at
                            ? ` · Expires ${new Date(announcement.expires_at).toLocaleDateString(
                                undefined,
                                { day: 'numeric', month: 'short', year: 'numeric' }
                              )}`
                            : ''}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => handleToggle(announcement)}
                          disabled={isBusy}
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : announcement.active ? (
                            'Pause'
                          ) : (
                            'Activate'
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setPendingDelete(announcement)}
                          aria-label={`Delete ${announcement.title}`}
                        >
                          <Trash2 className="h-4 w-4 text-red-500" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="order-1 h-fit lg:order-2">
        <CardHeader>
          <CardTitle>New Announcement</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. Exam timetable released"
              maxLength={120}
              required
            />

            <Textarea
              label="Message"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Write the news you want everyone to see when they log in."
              rows={5}
              maxLength={2000}
              required
            />

            <div className="space-y-2">
              <label className="block text-sm font-medium text-slate-700">
                Image (optional)
              </label>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(event) => handleImageSelect(event.target.files?.[0] ?? null)}
              />
              {imagePreview ? (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={imagePreview}
                    alt="Announcement image preview"
                    className="max-h-52 w-full object-contain"
                  />
                  <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-white px-2 py-1.5">
                    <span className="min-w-0 truncate text-xs text-slate-500">
                      {imageFile?.name}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-primary hover:bg-primary/5"
                      >
                        <Upload className="h-3 w-3" />
                        Change
                      </button>
                      <button
                        type="button"
                        onClick={clearImage}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                      >
                        <X className="h-3 w-3" />
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-4 text-sm text-slate-600 transition-colors hover:border-primary hover:text-primary"
                >
                  <ImagePlus className="h-4 w-4" />
                  Upload image (JPG, PNG or WebP, max {Math.round(ANNOUNCEMENT_IMAGE_MAX_BYTES / (1024 * 1024))} MB)
                </button>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="announcement-type" className="block text-sm font-medium text-slate-700">
                  Type
                </label>
                <select
                  id="announcement-type"
                  value={type}
                  onChange={(event) => setType(event.target.value as AnnouncementType)}
                  className="w-full rounded-lg border border-border bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="info">Info</option>
                  <option value="success">Success</option>
                  <option value="warning">Warning</option>
                  <option value="error">Alert</option>
                  <option value="system">System</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="announcement-audience" className="block text-sm font-medium text-slate-700">
                  Audience
                </label>
                <select
                  id="announcement-audience"
                  value={audience}
                  onChange={(event) => setAudience(event.target.value as AnnouncementAudience)}
                  className="w-full rounded-lg border border-border bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="students">Students</option>
                  <option value="staff">Staff &amp; teachers</option>
                  <option value="everyone">Everyone</option>
                </select>
              </div>
            </div>

            <Input
              label="Expires on (optional)"
              type="date"
              value={expiresAt}
              onChange={(event) => setExpiresAt(event.target.value)}
            />

            {error && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
            )}
            {success && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                {success}
              </p>
            )}

            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Publishing...
                </>
              ) : (
                'Publish Announcement'
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        onConfirm={handleDelete}
        title="Delete announcement?"
        description={
          pendingDelete
            ? `"${pendingDelete.title}" will be removed and will no longer pop up for users.`
            : ''
        }
        confirmLabel="Delete"
        loading={deleting}
      />
    </div>
  );
}
