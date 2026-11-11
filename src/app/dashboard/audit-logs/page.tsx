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
  const page = Number(params.page || 1);
  const limit = Number(params.limit || 50);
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

  const [{ entries, totalCount, rawCount }, modules, actions, entityTypes] = await Promise.all([
    getGroupedAuditLogs(filters, limit, offset),
    getAuditLogModules(),
    getAuditLogActions(),
    getAuditLogEntityTypes(),
  ]);

  const totalPages = Math.ceil(totalCount / limit);

  return (
    <AuditLogsClient
      entries={entries}
      totalCount={totalCount}
      rawCount={rawCount}
      currentPage={page}
      totalPages={totalPages}
      limit={limit}
      pageData={{ modules, actions, entityTypes }}
      filters={filters}
    />
  );
}
