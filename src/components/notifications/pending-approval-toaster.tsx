'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Banknote,
  Bell,
  CreditCard,
  GraduationCap,
  Loader2,
  Repeat,
  UserMinus,
  X,
} from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import {
  getPendingApprovalSummary,
  type PendingApprovalSummary,
} from '@/app/actions/pending-approvals';

const ACK_KEY = 'pending-approvals-acknowledged';
const POLL_INTERVAL_MS = 60_000;
const FIRST_CHECK_DELAY_MS = 1_500;

const queueIcons: Record<string, typeof CreditCard> = {
  'fee-payments': CreditCard,
  'admission-payments': Banknote,
  'retake-applications': GraduationCap,
  'portal-retakes': Repeat,
  deregistrations: UserMinus,
};

export function PendingApprovalToaster() {
  const router = useRouter();
  const [summary, setSummary] = useState<PendingApprovalSummary | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const acknowledge = useCallback((signature: string) => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem(ACK_KEY, signature);
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const next = await getPendingApprovalSummary();
      setSummary(next);
    } catch (error) {
      console.error('Failed to check pending approvals:', error);
    }
  }, []);

  useEffect(() => {
    const firstCheck = setTimeout(refresh, FIRST_CHECK_DELAY_MS);
    const interval = setInterval(refresh, POLL_INTERVAL_MS);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };

    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearTimeout(firstCheck);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [refresh]);

  // Pop a toast for approvals the admin has not already acknowledged this session.
  useEffect(() => {
    if (!summary || summary.total === 0) {
      setIsVisible(false);
      return;
    }

    const acknowledged = sessionStorage.getItem(ACK_KEY);
    if (summary.signature !== acknowledged) {
      setIsVisible(true);
    }
  }, [summary]);

  const handleDismiss = () => {
    if (summary) acknowledge(summary.signature);
    setIsVisible(false);
  };

  const handleReview = () => {
    if (summary) acknowledge(summary.signature);
    setIsVisible(false);
    setIsModalOpen(true);
  };

  const handleOpenQueue = (route: string) => {
    setIsModalOpen(false);
    router.push(route);
  };

  return (
    <>
      {isVisible && summary && summary.total > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 top-20 z-[60] w-[calc(100vw-2rem)] max-w-sm animate-toast-in rounded-xl border border-amber-200 bg-white shadow-2xl"
        >
          <div className="flex items-start gap-3 border-b border-amber-100 bg-amber-50/60 px-4 py-3">
            <div className="rounded-lg bg-amber-100 p-2">
              <Bell className="h-5 w-5 text-amber-600" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900">Pending approvals</p>
              <p className="text-xs text-amber-700">
                {summary.total} item{summary.total === 1 ? '' : 's'} waiting for your review
              </p>
            </div>
            <button
              type="button"
              onClick={handleDismiss}
              className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-white hover:text-slate-600"
              aria-label="Dismiss pending approval notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-2 px-4 py-3">
            {summary.queues.map((queue) => {
              const Icon = queueIcons[queue.id] ?? Bell;
              return (
                <button
                  key={queue.id}
                  type="button"
                  onClick={() => handleOpenQueue(queue.route)}
                  className="flex w-full items-center gap-3 rounded-lg border border-slate-100 px-3 py-2 text-left transition-colors hover:bg-slate-50"
                >
                  <Icon className="h-4 w-4 shrink-0 text-slate-500" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-800">
                      {queue.title}
                    </span>
                    <span className="block truncate text-xs text-slate-500">
                      {queue.description}
                    </span>
                  </span>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                    {queue.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-3">
            <Button variant="secondary" size="sm" onClick={handleDismiss}>
              Dismiss
            </Button>
            <Button size="sm" onClick={handleReview} className="gap-1">
              Review
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}

      <Modal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Pending approvals"
        description="Choose a queue to review and approve."
        size="lg"
      >
        <div className="space-y-3">
          {summary && summary.total > 0 ? (
            summary.queues.map((queue) => {
              const Icon = queueIcons[queue.id] ?? Bell;
              return (
                <div
                  key={queue.id}
                  className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-4"
                >
                  <div className="rounded-lg bg-amber-50 p-2">
                    <Icon className="h-5 w-5 text-amber-600" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900">
                      {queue.title} ({queue.count})
                    </p>
                    <p className="text-sm text-slate-600">{queue.description}</p>
                  </div>
                  <Button size="sm" onClick={() => handleOpenQueue(queue.route)}>
                    Review
                  </Button>
                </div>
              );
            })
          ) : (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin" />
              Checking pending approvals...
            </div>
          )}

          <div className="flex justify-end border-t border-slate-200 pt-4">
            <Button variant="secondary" onClick={() => setIsModalOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
