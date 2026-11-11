'use client';

import { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader, DataTable } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import Select from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/lib/utils';
import { Download, Search, Filter, X, FileText, Shield, AlertCircle, CheckCircle, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';
import type { GroupedAuditLog } from '@/app/actions/audit-logs';

type SortKey = 'date' | 'actor' | 'user' | 'action' | 'module' | 'entity' | 'details' | 'status' | 'count';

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
      className={`px-6 py-3 text-left font-medium text-slate-500 cursor-pointer select-none hover:text-slate-700 ${className}`}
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

interface AuditLogsClientProps {
  entries: GroupedAuditLog[];
  totalCount: number;
  rawCount: number;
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
  currentPage,
  totalPages,
  limit,
  pageData,
  filters,
}: AuditLogsClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [showFilters, setShowFilters] = useState(false);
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

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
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
    <div>
      <PageHeader
        title="Audit Logs"
        description={`Unique entries: ${totalCount} · Raw records: ${rawCount}`}
        action={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => setShowFilters(!showFilters)}
              className="flex items-center gap-2"
            >
              <Filter className="h-4 w-4" />
              {showFilters ? 'Hide Filters' : 'Show Filters'}
            </Button>
            <Button onClick={exportData} className="flex items-center gap-2">
              <Download className="h-4 w-4" />
              Export
            </Button>
          </div>
        }
      />

      {showFilters && (
        <div className="mb-6 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">Filters</h3>
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <X className="h-4 w-4 mr-1" />
              Clear All
            </Button>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Search</label>
              <Input
                placeholder="User, action, module, or entity"
                value={filters.search || ''}
                onChange={(e) => updateFilter('search', e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Module</label>
              <Select
                value={filters.module || ''}
                onChange={(value) => updateFilter('module', value)}
                options={[
                  { value: '', label: 'All Modules' },
                  ...pageData.modules.map((m) => ({
                    value: m,
                    label: m,
                  })),
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Action</label>
              <Select
                value={filters.action || ''}
                onChange={(value) => updateFilter('action', value)}
                options={[
                  { value: '', label: 'All Actions' },
                  ...pageData.actions.map((a) => ({
                    value: a,
                    label: a,
                  })),
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Entity Type</label>
              <Select
                value={filters.entityType || ''}
                onChange={(value) => updateFilter('entityType', value)}
                options={[
                  { value: '', label: 'All Entity Types' },
                  ...pageData.entityTypes.map((e) => ({
                    value: e,
                    label: e,
                  })),
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Actor Type</label>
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
              <label className="mb-1 block text-sm font-medium text-slate-700">Status</label>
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
              <label className="mb-1 block text-sm font-medium text-slate-700">Date From</label>
              <Input
                type="date"
                value={filters.dateFrom || ''}
                onChange={(e) => updateFilter('dateFrom', e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Date To</label>
              <Input
                type="date"
                value={filters.dateTo || ''}
                onChange={(e) => updateFilter('dateTo', e.target.value)}
              />
            </div>
          </div>
        </div>
      )}

      {entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white py-16 text-center text-slate-500">
          No audit logs found.
        </div>
      ) : (
        <>
          <DataTable>
            <table className="w-full text-sm">
              <thead className="border-b border-slate-100 bg-slate-50">
                <tr>
                  <th className="px-6 py-3 text-left font-medium text-slate-500 w-12">S/N</th>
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
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-6 py-4 text-slate-600">{(currentPage - 1) * limit + index + 1}</td>
                    <td className="px-6 py-4 text-slate-600">
                      <div className="flex items-center gap-2">
                        <span>{formatDate(log.created_at)}</span>
                        {count > 1 && (
                          <Badge variant="secondary" className="bg-blue-100 text-blue-800">
                            ×{count}
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs text-slate-400">
                        {new Date(log.created_at).toLocaleTimeString()}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <Badge variant="secondary" className="text-xs">
                        {log.actor_type || 'SYSTEM'}
                      </Badge>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-medium text-slate-900">{log.user_name || 'System'}</div>
                      <div className="text-xs text-slate-500">{log.user_email || 'N/A'}</div>
                      <div className="text-xs text-slate-400">{log.user_role || 'N/A'}</div>
                    </td>
                    <td className="px-6 py-4 text-slate-600">
                      <Badge className="bg-slate-100 text-slate-700">
                        {log.action}
                      </Badge>
                    </td>
                    <td className="px-6 py-4 text-slate-600">{log.module}</td>
                    <td className="px-6 py-4 text-slate-600 max-w-[220px]">
                      <div className="font-medium">{log.entity_type || 'N/A'}</div>
                      <div className="text-xs text-slate-500 break-words">
                        {entityNames.length > 0 ? entityNames.join(', ') : 'N/A'}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-slate-600 max-w-xs truncate">
                      {log.details || 'N/A'}
                      {detailVariants > 1 && (
                        <div className="text-xs text-slate-400">({detailVariants} detail variants)</div>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {log.status === 'success' ? (
                        <Badge variant="default" className="flex items-center gap-1 bg-emerald-100 text-emerald-800">
                          <CheckCircle className="h-3 w-3" />
                          Success
                        </Badge>
                      ) : log.status === 'failure' ? (
                        <Badge variant="destructive" className="flex items-center gap-1">
                          <AlertCircle className="h-3 w-3" />
                          Failure
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="flex items-center gap-1">
                          <Shield className="h-3 w-3" />
                          Pending
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTable>

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between">
              <div className="text-sm text-slate-600">
                Showing {totalCount === 0 ? 0 : (currentPage - 1) * limit + 1} to {Math.min(currentPage * limit, totalCount)} of {totalCount} unique entries ({rawCount} raw records)
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => goToPage(currentPage - 1)}
                  disabled={currentPage === 1}
                >
                  Previous
                </Button>
                <span className="flex items-center px-3 text-sm text-slate-600">
                  Page {currentPage} of {totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => goToPage(currentPage + 1)}
                  disabled={currentPage === totalPages}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
