'use client';

import { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader, DataTable } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import Select from '@/components/ui/select';
import { formatDate } from '@/lib/utils';
import {
  Download,
  Search,
  Filter,
  X,
  Shield,
  AlertTriangle,
  CheckCircle2,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Activity,
  Users,
  TrendingUp,
  Layers,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { GroupedAuditLog, AuditLogStats } from '@/app/actions/audit-logs';

type SortKey = 'date' | 'actor' | 'user' | 'action' | 'module' | 'entity' | 'details' | 'status' | 'count';

type FilterKey = 'search' | 'userId' | 'action' | 'module' | 'entityType' | 'actorType' | 'status' | 'dateFrom' | 'dateTo';

const FILTER_CHIPS: { key: FilterKey; label: string }[] = [
  { key: 'search', label: 'Search' },
  { key: 'module', label: 'Module' },
  { key: 'action', label: 'Action' },
  { key: 'entityType', label: 'Entity' },
  { key: 'actorType', label: 'Actor' },
  { key: 'status', label: 'Status' },
  { key: 'dateFrom', label: 'From' },
  { key: 'dateTo', label: 'To' },
];

const ACTOR_STYLES: Record<string, string> = {
  ADMIN: 'bg-blue-50 text-blue-700 ring-blue-200',
  STAFF: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  STUDENT: 'bg-violet-50 text-violet-700 ring-violet-200',
  SYSTEM: 'bg-slate-100 text-slate-600 ring-slate-200',
};

function getSortValue(entry: GroupedAuditLog, key: SortKey): string | number {
  const { log, count, entityNames } = entry;
  switch (key) {
    case 'date':
      return new Date(log.created_at).getTime();
    case 'actor':
      return log.actor_type || '';
    case 'user':
      return log.user_name || '';
    case 'action':
      return log.action;
    case 'module':
      return log.module;
    case 'entity':
      return entityNames.length > 0 ? entityNames.join(', ') : (log.entity_type || '');
    case 'details':
      return log.details || '';
    case 'status':
      return log.status;
    case 'count':
      return count;
  }
}

function actionTone(action: string): string {
  const value = action.toLowerCase();
  if (/(delete|remove|reject|revoke|discard)/.test(value)) {
    return 'bg-red-50 text-red-700 ring-red-200';
  }
  if (/(create|add|approve|register|enroll|import|upload)/.test(value)) {
    return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  }
  if (/(update|edit|change|modify|adjust)/.test(value)) {
    return 'bg-blue-50 text-blue-700 ring-blue-200';
  }
  if (/(login|logout|auth|signin|sign-in|password)/.test(value)) {
    return 'bg-violet-50 text-violet-700 ring-violet-200';
  }
  if (/(export|download|view|read)/.test(value)) {
    return 'bg-cyan-50 text-cyan-700 ring-cyan-200';
  }
  return 'bg-slate-100 text-slate-600 ring-slate-200';
}

function getInitials(name: string | null | undefined): string {
  if (!name) return 'SY';
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? '').join('') || 'SY';
}

function timeAgo(iso: string | null): string {
  if (!iso) return 'no activity yet';
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(iso);
}

function dateLabel(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return formatDate(iso);
}

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function SortableTh({
  label,
  sortKey,
  currentKey,
  direction,
  onSort,
  className = '',
}: {
  label: string;
  sortKey: SortKey;
  currentKey: SortKey | null;
  direction: 'asc' | 'desc';
  onSort: (key: SortKey) => void;
  className?: string;
}) {
  const active = currentKey === sortKey;
  return (
    <th
      className={`cursor-pointer select-none whitespace-nowrap px-2 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500 hover:text-slate-700 ${className}`}
      onClick={() => onSort(sortKey)}
      aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : undefined}
    >
      <span className="inline-flex items-center gap-1">
        {label}
        {active ? (
          direction === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
        ) : (
          <ArrowUpDown className="h-3 w-3 opacity-40" />
        )}
      </span>
    </th>
  );
}

const KPI_TONES = {
  primary: {
    bar: 'bg-gradient-to-r from-[#002060] to-[#3b5bdb]',
    icon: 'bg-[#eef2f9] text-[#002060]',
  },
  emerald: {
    bar: 'bg-gradient-to-r from-emerald-500 to-emerald-300',
    icon: 'bg-emerald-50 text-emerald-600',
  },
  red: {
    bar: 'bg-gradient-to-r from-red-500 to-orange-400',
    icon: 'bg-red-50 text-red-600',
  },
  amber: {
    bar: 'bg-gradient-to-r from-[#c98f06] to-[#f0a808]',
    icon: 'bg-[#fef9ec] text-[#b47b00]',
  },
} as const;

function KpiCard({
  title,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  title: string;
  value: string | number;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: keyof typeof KPI_TONES;
}) {
  const styles = KPI_TONES[tone];
  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
      <span className={`absolute inset-x-0 top-0 h-1 ${styles.bar}`} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{value}</p>
          <p className="mt-1 truncate text-xs text-slate-500">{hint}</p>
        </div>
        <div className={`shrink-0 rounded-lg p-2.5 ${styles.icon}`}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}

function ActivityChart({ data }: { data: { date: string; count: number }[] }) {
  const max = Math.max(1, ...data.map((day) => day.count));
  const total = data.reduce((sum, day) => sum + day.count, 0);
  const todayKey = data[data.length - 1]?.date;

  return (
    <div className="h-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-5 flex items-start justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <TrendingUp className="h-4 w-4 text-[#002060]" />
            Activity
          </h3>
          <p className="mt-1 text-xs text-slate-500">Events per day over the last 7 days</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold tabular-nums text-slate-900">{total}</p>
          <p className="text-[10px] uppercase tracking-wide text-slate-400">this week</p>
        </div>
      </div>
      <div className="flex h-40 items-end gap-2">
        {data.map((day) => {
          const isToday = day.date === todayKey;
          const height = day.count === 0 ? 3 : Math.max(8, Math.round((day.count / max) * 100));
          const label = new Date(`${day.date}T00:00:00`).toLocaleDateString('en-GB', {
            weekday: 'short',
          });
          return (
            <div key={day.date} className="group flex h-full flex-1 flex-col items-center justify-end gap-1.5">
              <span className="text-[10px] font-semibold tabular-nums text-slate-500">
                {day.count || ''}
              </span>
              <div className="flex w-full flex-1 items-end">
                <div
                  title={`${day.count} events on ${formatDate(day.date)}`}
                  style={{ height: `${height}%` }}
                  className={`w-full rounded-t-md transition-all duration-300 ${
                    isToday
                      ? 'bg-gradient-to-t from-[#b47b00] to-[#f0a808]'
                      : day.count === 0
                        ? 'bg-slate-200'
                        : 'bg-gradient-to-t from-[#002060] to-[#3b5bdb] opacity-80 group-hover:opacity-100'
                  }`}
                />
              </div>
              <span className={`text-[10px] ${isToday ? 'font-semibold text-slate-700' : 'text-slate-400'}`}>
                {label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ModuleBreakdown({ data }: { data: { module: string; count: number }[] }) {
  const max = Math.max(1, ...data.map((item) => item.count));
  return (
    <div className="h-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Layers className="h-4 w-4 text-[#002060]" />
        Top modules
      </h3>
      <p className="mt-1 text-xs text-slate-500">Where activity is concentrated</p>

      {data.length === 0 ? (
        <p className="py-8 text-center text-xs text-slate-400">No module activity recorded.</p>
      ) : (
        <div className="mt-5 space-y-3.5">
          {data.map((item) => (
            <div key={item.module}>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium capitalize text-slate-700">{item.module}</span>
                <span className="tabular-nums text-slate-500">{item.count}</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#002060] to-[#3b5bdb]"
                  style={{ width: `${Math.max(4, Math.round((item.count / max) * 100))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface AuditLogsClientProps {
  entries: GroupedAuditLog[];
  totalCount: number;
  rawCount: number;
  stats: AuditLogStats;
  currentPage: number;
  totalPages: number;
  limit: number;
  pageData: {
    modules: string[];
    actions: string[];
    entityTypes: string[];
  };
  filters: {
    search?: string;
    userId?: string;
    action?: string;
    module?: string;
    entityType?: string;
    actorType?: string;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
  };
}

export function AuditLogsClient({
  entries,
  totalCount,
  rawCount,
  stats,
  currentPage,
  totalPages,
  limit,
  pageData,
  filters,
}: AuditLogsClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [showFilters, setShowFilters] = useState(() =>
    FILTER_CHIPS.some((chip) => !!filters[chip.key])
  );
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const sortedEntries = useMemo(() => {
    if (!sortKey) return entries;
    const sorted = [...entries];
    sorted.sort((a, b) => {
      const va = getSortValue(a, sortKey);
      const vb = getSortValue(b, sortKey);
      const cmp =
        typeof va === 'number' && typeof vb === 'number'
          ? va - vb
          : String(va).trim().toLowerCase().localeCompare(String(vb).trim().toLowerCase());
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [entries, sortKey, sortDir]);

  const activeFilters = FILTER_CHIPS.filter((chip) => !!filters[chip.key]);

  const successRate =
    stats.totalEvents > 0 ? Math.round((stats.success / stats.totalEvents) * 100) : 0;

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  function updateFilter(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) {
      params.set(key, value);
    } else {
      params.delete(key);
    }
    params.set('page', '1'); // Reset to first page when filtering
    router.push(`/dashboard/audit-logs?${params.toString()}`);
  }

  function updateLimit(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set('limit', value);
    params.set('page', '1');
    router.push(`/dashboard/audit-logs?${params.toString()}`);
  }

  function clearFilters() {
    router.push('/dashboard/audit-logs');
  }

  function goToPage(page: number) {
    const params = new URLSearchParams(searchParams.toString());
    params.set('page', page.toString());
    router.push(`/dashboard/audit-logs?${params.toString()}`);
  }

  function exportData() {
    // Create CSV content
    const headers = [
      'Date',
      'Count',
      'User',
      'User Role',
      'Action',
      'Module',
      'Entity Type',
      'Entity Name',
      'Details',
      'IP Address',
      'Status',
    ];

    const rows = sortedEntries.map(({ log, count, entityNames }) => [
      formatDate(log.created_at),
      String(count),
      log.user_name || 'System',
      log.user_role || 'N/A',
      log.action,
      log.module,
      log.entity_type || 'N/A',
      entityNames.length > 0 ? entityNames.join(' | ') : 'N/A',
      log.details || 'N/A',
      log.ip_address || 'N/A',
      log.status,
    ]);

    const csvContent = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-logs-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Logs"
        description="Every significant action across the system, grouped by actor, action and day."
        action={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => setShowFilters(!showFilters)}
              className="flex items-center gap-2"
            >
              <Filter className="h-4 w-4" />
              Filters
              {activeFilters.length > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#002060] px-1.5 text-[10px] font-semibold text-white">
                  {activeFilters.length}
                </span>
              )}
            </Button>
            <Button onClick={exportData} className="flex items-center gap-2">
              <Download className="h-4 w-4" />
              Export
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="Total events"
          value={rawCount.toLocaleString()}
          hint={`${totalCount.toLocaleString()} grouped · last ${timeAgo(stats.lastActivity)}`}
          icon={Activity}
          tone="primary"
        />
        <KpiCard
          title="Success rate"
          value={stats.totalEvents > 0 ? `${successRate}%` : '—'}
          hint={`${stats.success.toLocaleString()} successful events`}
          icon={CheckCircle2}
          tone="emerald"
        />
        <KpiCard
          title="Failures"
          value={stats.failure.toLocaleString()}
          hint={stats.pending > 0 ? `${stats.pending} pending review` : 'No pending events'}
          icon={AlertTriangle}
          tone="red"
        />
        <KpiCard
          title="Active users"
          value={stats.activeUsers.toLocaleString()}
          hint="Distinct actors in this view"
          icon={Users}
          tone="amber"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ActivityChart data={stats.daily} />
        </div>
        <ModuleBreakdown data={stats.byModule} />
      </div>

      {showFilters && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Filters</h3>
              <p className="text-xs text-slate-500">Narrow the log by actor, action, module or date.</p>
            </div>
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <X className="mr-1 h-4 w-4" />
              Clear all
            </Button>
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Search
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="User, action, module, or entity"
                  value={filters.search || ''}
                  onChange={(e) => updateFilter('search', e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Module
              </label>
              <Select
                value={filters.module || ''}
                onChange={(value) => updateFilter('module', value)}
                options={[
                  { value: '', label: 'All Modules' },
                  ...pageData.modules.map((m) => ({ value: m, label: m })),
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Action
              </label>
              <Select
                value={filters.action || ''}
                onChange={(value) => updateFilter('action', value)}
                options={[
                  { value: '', label: 'All Actions' },
                  ...pageData.actions.map((a) => ({ value: a, label: a })),
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Entity Type
              </label>
              <Select
                value={filters.entityType || ''}
                onChange={(value) => updateFilter('entityType', value)}
                options={[
                  { value: '', label: 'All Entity Types' },
                  ...pageData.entityTypes.map((e) => ({ value: e, label: e })),
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Actor Type
              </label>
              <Select
                value={filters.actorType || ''}
                onChange={(value) => updateFilter('actorType', value)}
                options={[
                  { value: '', label: 'All Actors' },
                  { value: 'ADMIN', label: 'Admin' },
                  { value: 'STAFF', label: 'Staff' },
                  { value: 'STUDENT', label: 'Student' },
                  { value: 'SYSTEM', label: 'System' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Status
              </label>
              <Select
                value={filters.status || ''}
                onChange={(value) => updateFilter('status', value)}
                options={[
                  { value: '', label: 'All Statuses' },
                  { value: 'success', label: 'Success' },
                  { value: 'failure', label: 'Failure' },
                  { value: 'pending', label: 'Pending' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Date From
              </label>
              <Input
                type="date"
                value={filters.dateFrom || ''}
                onChange={(e) => updateFilter('dateFrom', e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Date To
              </label>
              <Input
                type="date"
                value={filters.dateTo || ''}
                onChange={(e) => updateFilter('dateTo', e.target.value)}
              />
            </div>
          </div>
        </div>
      )}

      {activeFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Active filters:</span>
          {activeFilters.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => updateFilter(chip.key, '')}
              className="group inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 shadow-sm transition hover:border-red-200 hover:text-red-700"
              title={`Remove ${chip.label} filter`}
            >
              <span className="font-medium text-slate-500">{chip.label}:</span>
              <span className="max-w-[160px] truncate">{filters[chip.key]}</span>
              <X className="h-3 w-3 opacity-50 group-hover:opacity-100" />
            </button>
          ))}
        </div>
      )}

      {entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white py-20 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
            <Search className="h-6 w-6 text-slate-400" />
          </div>
          <p className="font-medium text-slate-700">No audit logs found</p>
          <p className="mt-1 text-sm text-slate-500">
            {activeFilters.length > 0
              ? 'Try clearing some filters to widen the search.'
              : 'Activity will appear here as users work in the system.'}
          </p>
        </div>
      ) : (
        <>
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Event log</h2>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  {totalCount.toLocaleString()} grouped
                </span>
                {rawCount !== totalCount && (
                  <span className="text-[11px] text-slate-400">
                    {rawCount.toLocaleString()} raw events
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-400">Click a column to sort</span>
            </div>

            <DataTable>
              <table className="w-full text-[13px]">
                <thead className="border-b border-slate-100 bg-slate-50/80">
                  <tr>
                    <th className="w-10 px-2 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      S/N
                    </th>
                    <SortableTh label="Date" sortKey="date" currentKey={sortKey} direction={sortDir} onSort={handleSort} />
                    <SortableTh label="Actor" sortKey="actor" currentKey={sortKey} direction={sortDir} onSort={handleSort} />
                    <SortableTh label="User" sortKey="user" currentKey={sortKey} direction={sortDir} onSort={handleSort} />
                    <SortableTh label="Action" sortKey="action" currentKey={sortKey} direction={sortDir} onSort={handleSort} />
                    <SortableTh label="Module" sortKey="module" currentKey={sortKey} direction={sortDir} onSort={handleSort} />
                    <SortableTh label="Entity" sortKey="entity" currentKey={sortKey} direction={sortDir} onSort={handleSort} />
                    <SortableTh label="Details" sortKey="details" currentKey={sortKey} direction={sortDir} onSort={handleSort} />
                    <SortableTh label="Status" sortKey="status" currentKey={sortKey} direction={sortDir} onSort={handleSort} />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedEntries.map(({ log, count, entityNames, detailVariants }, index) => (
                    <tr key={log.id} className="align-top transition-colors hover:bg-slate-50/80">
                      <td className="px-2 py-2.5 text-xs text-slate-400">
                        {(currentPage - 1) * limit + index + 1}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-slate-700">{dateLabel(log.created_at)}</span>
                          {count > 1 && (
                            <span
                              className="rounded-full bg-[#eef2f9] px-1.5 py-0.5 text-[10px] font-semibold text-[#002060]"
                              title={`${count} events grouped together`}
                            >
                              ×{count}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">{timeLabel(log.created_at)}</div>
                      </td>
                      <td className="px-2 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ring-inset ${
                            ACTOR_STYLES[log.actor_type || 'SYSTEM'] ?? ACTOR_STYLES.SYSTEM
                          }`}
                        >
                          {log.actor_type || 'SYSTEM'}
                        </span>
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#eef2f9] text-[10px] font-bold text-[#002060]">
                            {getInitials(log.user_name)}
                          </span>
                          <div className="min-w-0">
                            <div className="max-w-[130px] truncate font-medium text-slate-900" title={log.user_name || 'System'}>
                              {log.user_name || 'System'}
                            </div>
                            <div className="max-w-[130px] truncate text-[11px] text-slate-500" title={log.user_email || ''}>
                              {log.user_email || log.user_role || 'N/A'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2.5">
                        <span
                          className={`inline-flex max-w-[140px] items-center truncate rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${actionTone(log.action)}`}
                          title={log.action}
                        >
                          {log.action}
                        </span>
                      </td>
                      <td className="px-2 py-2.5">
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-600">
                          {log.module}
                        </span>
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="max-w-[160px] truncate font-medium capitalize text-slate-700">
                          {log.entity_type || '—'}
                        </div>
                        <div
                          className="max-w-[160px] truncate text-[11px] text-slate-500"
                          title={entityNames.join(', ')}
                        >
                          {entityNames.length > 0 ? entityNames.join(', ') : '—'}
                        </div>
                      </td>
                      <td className="px-2 py-2.5">
                        <p
                          className="line-clamp-2 max-w-[220px] text-slate-600"
                          title={log.details || ''}
                        >
                          {log.details || '—'}
                        </p>
                        {detailVariants > 1 && (
                          <span className="text-[10px] text-slate-400">
                            {detailVariants} detail variants
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2.5">
                        {log.status === 'success' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                            <CheckCircle2 className="h-3 w-3" />
                            Success
                          </span>
                        ) : log.status === 'failure' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700 ring-1 ring-inset ring-red-200">
                            <AlertTriangle className="h-3 w-3" />
                            Failure
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-200">
                            <Shield className="h-3 w-3" />
                            Pending
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTable>

            <div className="mt-4 flex flex-col gap-3 text-[13px] text-slate-600 sm:flex-row sm:items-center sm:justify-between">
              <label className="flex items-center gap-2">
                <span>Rows per page</span>
                <select
                  value={String(limit)}
                  onChange={(event) => updateLimit(event.target.value)}
                  className="h-8 rounded-md border border-slate-300 bg-white px-2 text-[13px] text-slate-700 outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-100"
                  aria-label="Rows per page"
                >
                  <option value="10">10</option>
                  <option value="25">25</option>
                  <option value="50">50</option>
                  <option value="100">100</option>
                </select>
              </label>
              <span>
                Showing {totalCount === 0 ? 0 : (currentPage - 1) * limit + 1}–
                {Math.min(currentPage * limit, totalCount)} of {totalCount.toLocaleString()} grouped
                entries
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => goToPage(currentPage - 1)}
                  disabled={currentPage === 1}
                >
                  <ChevronLeft className="h-4 w-4" />
                  Previous
                </Button>
                <span className="px-1">
                  Page {currentPage} of {totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => goToPage(currentPage + 1)}
                  disabled={currentPage === totalPages}
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
