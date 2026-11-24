import {
  getGroupedAuditLogs,
  getAuditLogModules,
  getAuditLogActions,
  getAuditLogEntityTypes,
} from '@/app/actions/audit-logs';
import { AuditLogsClient } from '@/components/audit-logs/audit-logs-client';

export default async function AuditLogsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const pageParam = Number(params.page || 1);
  const page = Number.isFinite(pageParam) && pageParam > 0 ? Math.floor(pageParam) : 1;
  const limitParam = Number(params.limit || 50);
  const limit = [10, 25, 50, 100].includes(limitParam) ? limitParam : 50;
  const offset = (page - 1) * limit;

  const search = typeof params.search === 'string' ? params.search : undefined;
  const userId = typeof params.userId === 'string' ? params.userId : undefined;
  const action = typeof params.action === 'string' ? params.action : undefined;
  const module = typeof params.module === 'string' ? params.module : undefined;
  const entityType = typeof params.entityType === 'string' ? params.entityType : undefined;
  const actorType = typeof params.actorType === 'string' ? params.actorType : undefined;
  const status = typeof params.status === 'string' ? params.status : undefined;
  const dateFrom = typeof params.dateFrom === 'string' ? params.dateFrom : undefined;
  const dateTo = typeof params.dateTo === 'string' ? params.dateTo : undefined;

  const filters = { search, userId, action, module, entityType, actorType, status, dateFrom, dateTo };

  const [{ entries, totalCount, rawCount, stats }, modules, actions, entityTypes] = await Promise.all([
    getGroupedAuditLogs(filters, limit, offset),
    getAuditLogModules(),
    getAuditLogActions(),
    getAuditLogEntityTypes(),
  ]);

  const totalPages = Math.max(1, Math.ceil(totalCount / limit));

  return (
    <AuditLogsClient
      entries={entries}
      totalCount={totalCount}
      rawCount={rawCount}
      stats={stats}
      currentPage={page}
      totalPages={totalPages}
      limit={limit}
      pageData={{ modules, actions, entityTypes }}
      filters={filters}
    />
  );
}
