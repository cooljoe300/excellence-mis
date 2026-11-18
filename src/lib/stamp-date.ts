const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/**
 * Formats a document date for the office stamps as "DD MMM YYYY".
 * Date-only values (YYYY-MM-DD) are read as local dates so the day never drifts.
 * Returns '' when no valid date is supplied.
 */
export function formatStampDate(value?: string | null): string {
  if (!value) return '';
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  const parsed = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  return `${String(parsed.getDate()).padStart(2, '0')} ${MONTHS[parsed.getMonth()]} ${parsed.getFullYear()}`;
}
