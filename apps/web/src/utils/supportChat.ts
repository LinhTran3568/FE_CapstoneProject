import { SupportRequestStatus, type SupportRequestDetailDto, type SupportRequestMessageDto } from '@ticketshield/types';

type ChatLine = Pick<SupportRequestMessageDto, 'id' | 'senderName' | 'senderRole' | 'content' | 'attachmentUrl' | 'createdAt'>;

interface SupportChat {
  lines: ChatLine[];
  resolutionActionId?: string;
}

export function buildSupportChat(detail: SupportRequestDetailDto | null): SupportChat {
  if (!detail) return { lines: [] };

  const lines: ChatLine[] = detail.messages.filter(line => !line.isInternal && line.senderRole !== 'System');
  const summary = detail.resolutionSummary?.trim();
  const isResolved = detail.status === SupportRequestStatus.Resolved;
  const staffMatches = summary ? lines.filter(line =>
    (line.senderRole === 'Admin' || line.senderRole === 'Moderator') && line.content.trim() === summary
  ) : [];

  // Resolve stores the customer-visible reply at the same instant as ResolvedAt.
  const resolvedAt = detail.resolvedAt ? Date.parse(detail.resolvedAt) : NaN;
  const publishedResolution = staffMatches.find(line => line.createdAt === detail.resolvedAt)
    ?? staffMatches.find(line => Date.parse(line.createdAt) === resolvedAt);

  if (publishedResolution) {
    return { lines, resolutionActionId: isResolved ? publishedResolution.id : undefined };
  }

  // Older requests can have a summary without a corresponding public reply.
  if (!isResolved && (!summary || (!detail.resolvedAt && staffMatches.length > 0))) {
    return { lines };
  }

  const legacyResolution: ChatLine = {
    id: 'resolution-summary',
    senderName: 'Support',
    senderRole: 'Moderator',
    content: summary || 'Support marked this request as resolved.',
    createdAt: detail.resolvedAt ?? detail.closedAt ?? detail.updatedAt,
  };
  const timestamp = Date.parse(legacyResolution.createdAt);
  const nextIndex = lines.findIndex(line => Date.parse(line.createdAt) > timestamp);
  lines.splice(nextIndex === -1 ? lines.length : nextIndex, 0, legacyResolution);
  return { lines, resolutionActionId: isResolved ? legacyResolution.id : undefined };
}
