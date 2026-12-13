import type { SupportRequestSummaryDto } from '@ticketshield/types';

export type SupportQueueSort = 'newest' | 'oldest' | 'updated';

export function sortSupportQueue<T extends Pick<SupportRequestSummaryDto, 'id' | 'createdAt' | 'updatedAt'>>(
  requests: readonly T[],
  sort: SupportQueueSort,
): T[] {
  const field = sort === 'updated' ? 'updatedAt' : 'createdAt';
  const direction = sort === 'oldest' ? 1 : -1;

  return [...requests].sort((left, right) => {
    const timeOrder = Date.parse(left[field]) - Date.parse(right[field]);
    return direction * timeOrder || left.id.localeCompare(right.id);
  });
}
