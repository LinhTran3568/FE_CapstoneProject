// Trạng thái từng vé trong combo ở tab My Tickets. Hàm thuần, test bằng npm run test:passes.
import type { PurchasedTicketDto, PurchasedTicketItemDto } from '@ticketshield/types';

/** Trạng thái ở cổng làm vé không dùng để vào được nữa. Vé đang giữ tiền escrow vẫn vào được. */
const BLOCKED_LABEL: Record<string, string> = {
  USED: 'Checked in',
  LOCKED_FOR_RESALE: 'Listed for resale',
  EXPIRED: 'Expired',
  TRANSFERRED: 'Transferred',
  CANCELLED: 'Cancelled',
};

const normalize = (status?: string | null) => (status || '').trim().toUpperCase();

/** Nhãn của vé không dùng được, `null` khi vé vẫn dùng được. */
export const blockedPassLabel = (status?: string | null): string | null =>
  BLOCKED_LABEL[normalize(status)] ?? null;

const passStatus = (purchaseStatus: string, gateStatus?: string) =>
  gateStatus && blockedPassLabel(gateStatus) ? gateStatus : purchaseStatus;

/**
 * Ghép trạng thái cổng vào vé đã mua. Thẻ combo đi theo vé đầu tiên còn dùng được,
 * để quét một vé không khóa luôn các vé còn lại. Vé còn VALID ở cổng giữ trạng thái của đơn (IN_ESCROW...),
 * vì nút báo lỗi dựa vào trạng thái đó.
 */
export const withGateStatuses = (
  ticket: PurchasedTicketDto,
  liveStatuses: ReadonlyMap<string, string>
): PurchasedTicketDto => {
  const bundleItems = ticket.bundleItems?.map((item) => ({
    ...item,
    status: passStatus(item.status || ticket.status, liveStatuses.get(item.ticketCode)),
  }));

  const issued = (bundleItems ?? []).filter((item) => item.ticketCode);
  const primary = issued.find((item) => !blockedPassLabel(item.status)) ?? issued[0];

  if (!primary) {
    return {
      ...ticket,
      status: passStatus(ticket.status, liveStatuses.get(ticket.ticketPassCode)),
      bundleItems,
    };
  }

  return {
    ...ticket,
    ticketPassCode: primary.ticketCode,
    seatZone: primary.seatZone || ticket.seatZone,
    qrCodeData: primary.qrCodeData || ticket.qrCodeData,
    qrCodeImageUrl: primary.qrCodeImageUrl || ticket.qrCodeImageUrl,
    status: primary.status,
    bundleItems,
  };
};

/** Vé mở sẵn trong khung QR. Không còn vé nào dùng được thì mở vé đầu. */
export const firstUsableIndex = (items: ReadonlyArray<Pick<PurchasedTicketItemDto, 'status'>>): number =>
  Math.max(0, items.findIndex((item) => !blockedPassLabel(item.status)));
