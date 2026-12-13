// TicketShield AI Domain Models & Types

export type UserRole = 'BUYER' | 'RESELLER' | 'ADMIN' | 'ORGANIZER' | 'CSKH' | 'MODERATOR';

export interface User {
  id: string;
  email: string;
  fullName: string;
  phoneNumber: string;
  avatarUrl?: string;
  role: UserRole;
  isVerified: boolean;
  kycStatus: 'NOT_STARTED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  createdAt: string;
  reputationScore?: number;
  completedSalesCount?: number;
}

export type TicketStatus =
  | 'VALID'
  | 'USED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'TRANSFERRED'
  | 'PENDING_VERIFICATION';

/**
 * Resale listing lifecycle.
 * Mirrors the backend enum `TicketShield.Domain.Enums.ListingStatus`,
 * which the API serializes by name (e.g. "Verified").
 * - Verified    → listed and open for buyers
 * - Transacting → a buyer has paid into escrow
 * - Sold        → ownership transferred, escrow released
 * - Cancelled   → seller cancelled, original ticket unlocked at the organizer
 * - Expired     → closed by resale cut-off (2 hours before event start)
 */
export type ListingStatus =
  | 'Draft'
  | 'Verified'
  | 'Transacting'
  | 'Sold'
  | 'Cancelled'
  | 'Expired';

/** Mirrors the backend enum `TicketShield.Domain.Enums.VerificationStatus`. */
export type VerificationStatus =
  | 'PendingOtp'
  | 'Verified'
  | 'Rejected';

export interface TrendingEventDto {
  id?: string;
  eventId?: string;
  name: string;
  artist?: string;
  category?: string;
  city?: string;
  bannerUrl?: string;
  venue: string;
  description?: string;
  eventStartAt: string;
  eventEndAt?: string;
  minResalePrice?: number;
  originalPriceFrom?: number;
  totalAvailableListings: number;
  organizerName?: string;
}

export type MarketplaceListingDto = ResaleListingDetailDto;


export type EscrowStatus =
  | 'PENDING'
  | 'FUNDED'
  | 'RELEASED'
  | 'REFUNDED'
  | 'DISPUTED';

export type DisputeStatus =
  | 'OPEN'
  | 'UNDER_REVIEW'
  | 'RESOLVED_BUYER'
  | 'RESOLVED_SELLER'
  | 'CLOSED';

export type BotDecision = 'ALLOWED' | 'THROTTLED' | 'BLOCKED';

export interface Venue {
  id: string;
  name: string;
  address: string;
  city: string;
  country: string;
  capacity: number;
}

export interface Event {
  id: string;
  title: string;
  slug: string;
  description: string;
  category: 'CONCERT' | 'FESTIVAL' | 'SPORTS' | 'THEATER' | 'EXHIBITION';
  bannerImage: string;
  thumbnailImage: string;
  venue: Venue;
  startDate: string;
  endDate: string;
  organizerId: string;
  organizerName: string;
  minPrice: number;
  maxPrice: number;
  isHighDemand: boolean;
  status: 'UPCOMING' | 'ON_SALE' | 'SOLD_OUT' | 'POSTPONED' | 'CANCELLED' | 'COMPLETED';
}

export interface TicketType {
  id: string;
  eventId: string;
  name: string;
  zone: string;
  price: number;
  currency: string;
  totalQuantity: number;
  remainingQuantity: number;
}

export interface Ticket {
  id: string;
  ticketCode: string;
  eventId: string;
  eventTitle: string;
  eventDate: string;
  venueName: string;
  ticketTypeId: string;
  ticketTypeName: string;
  seatZone: string;
  seatRow?: string;
  seatNumber?: string;
  originalPrice: number;
  ownerId: string;
  ownerName: string;
  status: TicketStatus;
  qrCodeHash: string;
  issuedAt: string;
}

export interface TicketVerification {
  id: string;
  ticketId: string;
  verifierId: string;
  status: 'VERIFYING' | 'VERIFIED' | 'INVALID' | 'ALREADY_USED' | 'OWNERSHIP_MISMATCH' | 'TRANSFER_REQUIRED';
  verifiedAt?: string;
  organizerSignature?: string;
  rejectionReason?: string;
  verifiedBySystem: string;
}

export interface TicketListing {
  id: string;
  ticketId: string;
  sellerId: string;
  sellerName: string;
  sellerRating: number;
  sellerTotalSales: number;
  eventId: string;
  eventTitle: string;
  eventDate: string;
  bannerImage: string;
  venueName: string;
  seatZone: string;
  seatInfo: string;
  faceValue: number;
  resalePrice: number;
  status: ListingStatus;
  verificationId: string;
  verificationBadgeUrl?: string;
  createdAt: string;
  escrowProtection: boolean;
}

/**
 * One row of the seller's own listings.
 * GET /api/v1/resale-listings/my-listings → backend `SellerListingDto`.
 */
export interface SellerListingDto {
  listingId: string;
  eventId: string;
  eventName: string;
  eventVenue: string;
  /** ISO 8601 date-time with offset */
  eventStartAt: string;
  tierId: string;
  tierName: string;
  seatZone?: string | null;
  originalTicketCode: string;
  /** VND */
  originalPrice: number;
  /** VND, never above the event price ceiling */
  resalePrice: number;
  discountAmount: number;
  discountPercentage: number;
  isPrivate: boolean;
  /** Secret share token; only present when isPrivate is true */
  privateAccessToken: string | null;
  /** Backend-generated link (production domain); the web app builds its own link from the token */
  shareUrl: string | null;
  verificationStatus: VerificationStatus;
  listingStatus: ListingStatus;
  escrowStatus?: string | null;
  netSellerPayout?: number | null;
  sellerFee?: number | null;
  buyerFee?: number | null;
  totalBuyerPaid?: number | null;
  /** Money already refunded to the buyer for this ticket; excludes queued refunds. */
  buyerRefundAmount?: number | null;
  /** Seller's net proceeds returned in completed refunds, excluding platform fees. */
  sellerRefundAmount?: number | null;
  unlockAt?: string | null;
  inSettlementBuffer?: boolean;
  payoutStatus?: string | null;
  payoutProcessedAt?: string | null;
  /** VND the bank actually sent for this ticket (its share of a combo payout); null until a payout succeeds */
  payoutAmount?: number | null;
  /** The payout failed and is retried every hour; show payoutErrorMessage instead of a countdown */
  payoutRetrying?: boolean;
  payoutErrorMessage?: string | null;
  payoutBankInfo?: string | null;
  payoutCode?: string | null;
  payoutAccountName?: string | null;
  payoutBankCode?: string | null;
  payoutAccountNumber?: string | null;
  bankTransactionReference?: string | null;
  /** Dispute filed on the latest sale of this listing; opens the dispute progress drawer */
  disputeId?: string | null;
  createdAt: string;
  bundleId?: string | null;
  bundleTotalTickets?: number | null;
  isBundleAllOrNothing?: boolean;
}

/**
 * One payout the signed-in seller already requested.
 * GET /api/v1/payouts/my-payouts → backend `MyPayoutDto`.
 */
export interface MyPayoutDto {
  payoutId: string;
  payoutCode: string;
  escrowId: string;
  escrowStatus: string;
  unlockAt: string | null;
  eventName: string;
  originalTicketCode: string;
  /** D10: every ticket of the order (the seller's own codes); a combo has several. Missing on older BE. */
  ticketCodes?: string[];
  amount: number;
  status: string;
  recipientBankCode: string;
  recipientAccountNumber: string;
  recipientAccountName: string;
  bankReferenceCode: string | null;
  retryCount: number;
  lastErrorMessage: string | null;
  processedAt: string | null;
  createdAt: string;
}

/**
 * Purchased ticket pass for buyers
 * GET /api/v1/resale-listings/my-purchased-tickets
 */
export interface PurchasedTicketItemDto {
  listingId: string;
  ticketCode: string;
  /** Live organizer status for this individual pass, including USED after gate entry. */
  status?: string;
  seatZone: string;
  qrCodeData: string;
  qrCodeImageUrl: string;
}

export interface PurchasedTicketDto {
  escrowId: string;
  listingId: string;
  eventId: string;
  eventName: string;
  eventVenue: string;
  eventBannerUrl?: string | null;
  eventStartAt: string;
  tierName: string;
  seatZone: string;
  ticketPassCode: string;
  totalAmountPaid: number;
  status: 'VALID' | 'IN_ESCROW' | 'PENDING_PAYMENT' | 'DISPUTED' | string;
  paymentReference?: string | null;
  holdExpiresAt?: string | null;
  /** Where the money is (Locked, Releasing, Released, Disputed...), unlike `status` which is about the ticket */
  escrowStatus?: string | null;
  /** When the held money goes to the seller by itself; only set while it is held */
  escrowUnlockAt?: string | null;
  recipientName: string;
  recipientEmail: string;
  recipientPhone?: string | null;
  qrCodeData: string;
  qrCodeImageUrl: string;
  purchasedAt: string;
  /** Only set for the buyer who paid; empty for a recipient who got the ticket by email */
  disputeId?: string | null;
  /** True if buyer listed this ticket for resale, waiving dispute rights */
  disputeWaived?: boolean;

  bundleId?: string | null;
  bundleTotalTickets?: number | null;
  bundleItems?: PurchasedTicketItemDto[];
}

/**
 * Generic paginated response from backend `TicketShield.Application.Common.Models.PaginatedList<T>`.
 */
export interface PaginatedList<T> {
  items: T[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
}

export interface OrganizerDto {
  id: string;
  name: string;
  code?: string;
  logoUrl?: string;
  officialEmail?: string;
  status: string;
}

/**
 * Public marketplace resale listing.
 * GET /api/v1/resale-listings → backend `ResaleListingDetailDto`.
 */
export interface ResaleListingDetailDto {
  listingId: string;
  eventId: string;
  organizerId?: string;
  organizerName?: string;
  eventName: string;
  eventVenue: string;
  eventBannerUrl?: string | null;
  eventStartAt: string;
  tierId: string;
  tierName: string;
  seatZone?: string | null;
  originalPrice: number;
  resalePrice: number;
  discountAmount: number;
  discountPercentage: number;
  isPrivate: boolean;
  maskedTicketCode: string;
  verificationStatus: VerificationStatus;
  listingStatus: ListingStatus;
  sellerId: string;
  sellerFullName: string;
  unlockAt?: string | null;
  /** TC-PAY-15: the signed-in viewer is the buyer holding this listing (can go back to payment). */
  isHeldByMe?: boolean;
  serverNow?: string;
  createdAt: string;

  // Bundle support (FE-5.2.6 / BE-CORE-5.2.2)
  bundleId?: string | null;
  isBundleAllOrNothing?: boolean;
  bundleTotalTickets?: number;
  privateAccessToken?: string;
  bundleItems?: ResaleListingDetailDto[];
}

export interface HoldListingForPurchaseRequest {
  recipientName?: string;
  recipientEmail?: string;
  recipientIdCard?: string;
  recipientPhone?: string;
  privateAccessToken?: string;
  buyAsBundle?: boolean;
  selectedListingIds?: string[];
}

export interface ActiveVerificationSessionDto {
  verificationId: string;
  ticketCode: string;
  state: string;
  organizerId?: string | null;
  originalPrice?: number | null;
  priceCeiling?: number | null;
  markupPercent?: number | null;
  eventName?: string | null;
  eventVenue?: string | null;
  eventStartAt?: string | null;
  tierName?: string | null;
  seatZone?: string | null;
  organizerName?: string | null;
  expiresAt?: string | null;
  updatedAt: string;
}

export interface HoldListingForPurchaseResponse {
  escrowId: string;
  listingId: string;
  listingStatus: string;
  paymentReference: string;
  qrImageUrl: string;
  quickLinkUrl: string;
  bankBin: string;
  accountNumber: string;
  accountName: string;
  resalePrice: number;
  buyerFee: number;
  sellerFee: number;
  totalBuyerPaid: number;
  netSellerPayout: number;
  unlockAt: string;
  holdDurationSeconds: number;
  serverNow?: string;
  /** D2: extensions used on this hold, and the most allowed (admin setting Hold_MaxExtensions). */
  holdExtensionCount?: number;
  maxHoldExtensions?: number;
  /** TC-PAY-15: the buyer came back to their own open hold; holdExtended = this call moved its end time. */
  isRenewal?: boolean;
  holdExtended?: boolean;

  // Bundle support (FE-5.2.6 / BE-CORE-5.2.3)
  bundleId?: string | null;
  bundleTotalTickets?: number;
  bundleItems?: Array<{
    listingId: string;
    resalePrice: number;
    buyerFee: number;
    sellerFee: number;
  }>;
}

/** GET /api/v1/resale-listings/{id}/payment-status → backend GetPaymentStatusDto */
export interface PaymentStatusDto {
  listingId: string;
  escrowId: string;
  listingStatus: string;
  escrowStatus: string;
  paymentReference: string;
  unlockAt: string | null;
  inSettlementBuffer: boolean;
  paymentReceived: boolean;
  refundRequired: boolean;
  statusMessage: string;
}

/** GET /api/v1/mock-tickets/my-tickets (MockOrganizer :5001, Linh SCRUM-93) */
export interface MockTicketDto {
  id: string;
  ticketCode: string;
  eventName: string;
  seatZone: string;
  originalPrice: number;
  ownerEmail: string;
  ownerPhone?: string | null;
  ownerName?: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  lastPublicStaffActivityAt?: string | null;
}

export interface MockTicketsListResponse {
  success: boolean;
  count: number;
  data: MockTicketDto[];
}

export type GetPaymentStatusDto = PaymentStatusDto;

export interface UserBankAccountDto {
  id: string;
  userId: string;
  bankCode: string;
  bankAccountNumber: string;
  accountHolderName: string;
  isDefault: boolean;
  createdAt: string;
}

export interface CreateUserBankAccountRequest {
  bankCode: string;
  bankAccountNumber: string;
  accountHolderName: string;
  isDefault?: boolean;
}

/** POST /api/v1/resale-listings/{id}/cancel → backend `CancelResaleListingResponse`. */
export interface CancelResaleListingResponse {
  listingId: string;
  originalTicketCode: string;
  allCancelledTicketCodes?: string[];
  listingStatus: ListingStatus;
  cancelledAt: string;
}

export interface ResaleFeeConfigDto {
  buyerFeePercentage: number;
  sellerFeePercentage: number;
  minimumBuyerFee: number;
  minimumSellerFee: number;
  settlementBufferDurationSeconds?: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  buyerId: string;
  buyerName: string;
  listingId?: string;
  eventId: string;
  eventTitle: string;
  ticketQuantity: number;
  unitPrice: number;
  /**
   * Phí dịch vụ (nếu có). Lưu ý: Trong luồng mua vé sơ cấp (Organizer store), phí này bằng 0 (miễn phí).
   * Trong luồng mua vé thứ cấp (Resale/Marketplace), phí được lưu chi tiết qua buyerFee/sellerFee trên EscrowTransaction.
   */
  serviceFee: number;
  totalAmount: number;
  currency: string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'CANCELLED' | 'REFUNDED';
  escrowId?: string;
  createdAt: string;
}

export interface Payment {
  id: string;
  orderId: string;
  amount: number;
  currency: string;
  method: 'MOMO' | 'VNPAY' | 'BANK_TRANSFER' | 'CREDIT_CARD';
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  transactionReference: string;
  paidAt?: string;
}

export interface Escrow {
  id: string;
  orderId: string;
  buyerId: string;
  sellerId: string;
  amount: number;
  status: EscrowStatus;
  fundedAt?: string;
  releasedAt?: string;
  refundedAt?: string;
  disputeId?: string;
  autoReleaseAt: string;
}

export interface Transaction {
  id: string;
  type: 'TICKET_PURCHASE' | 'ESCROW_FUNDING' | 'ESCROW_RELEASE' | 'ESCROW_REFUND' | 'PLATFORM_FEE';
  amount: number;
  currency: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  referenceId: string;
  status: 'COMPLETED' | 'PENDING' | 'FAILED';
  timestamp: string;
}

export interface OwnershipTransfer {
  id: string;
  ticketId: string;
  fromUserId: string;
  toUserId: string;
  orderId: string;
  transferredAt: string;
  organizerConfirmationId: string;
  newQrCodeHash: string;
}

export interface BotRiskAssessment {
  score: number; // 0.00 to 1.00
  factors: {
    requestVelocity: number;
    mouseMovementEntropy?: number;
    typingPatternEntropy?: number;
    sessionAgeSeconds: number;
    ipReputation: 'CLEAN' | 'DATACENTER' | 'TOR' | 'HIGH_RISK_PROXY';
    deviceFingerprintHash: string;
  };
  decision: BotDecision;
  challengeRequired?: boolean;
}

export interface BotSession {
  id: string;
  userId?: string;
  ipAddress: string;
  userAgent: string;
  deviceFingerprint: string;
  country: string;
  riskScore: number;
  decision: BotDecision;
  requestsPerMinute: number;
  isBotPatternDetected: boolean;
  timestamp: string;
  status: 'ACTIVE' | 'TERMINATED' | 'CHALLENGED';
}

export interface Dispute {
  id: string;
  disputeNumber: string;
  orderId: string;
  buyerId: string;
  buyerName: string;
  sellerId: string;
  sellerName: string;
  reason: 'INVALID_TICKET_AT_VENUE' | 'ALREADY_SCANNED' | 'SEAT_MISMATCH' | 'TRANSFER_FAILED' | 'OTHER';
  description: string;
  evidenceUrls: string[];
  status: DisputeStatus;
  createdAt: string;
  resolvedAt?: string;
  adminResolutionNotes?: string;
}

export interface Notification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'ORDER_UPDATE' | 'VERIFICATION_COMPLETE' | 'ESCROW_RELEASED' | 'SECURITY_ALERT' | 'DISPUTE_UPDATE';
  isRead: boolean;
  createdAt: string;
  actionUrl?: string;
}

export interface AdminMetric {
  totalTransactions: number;
  verifiedTicketsCount: number;
  activeListingsCount: number;
  suspiciousListingsCount: number;
  botSessionsCount: number;
  allowedSessionsCount: number;
  throttledSessionsCount: number;
  blockedSessionsCount: number;
  detectionAccuracy: number;
  falsePositiveRate: number;
  openDisputesCount: number;
  totalEscrowVolumeVnd: number;
}

export interface SuspiciousListing {
  id: string;
  listingId: string;
  ticketId: string;
  sellerId: string;
  sellerName: string;
  eventTitle: string;
  priceDeltaPercentage: number; // e.g. +300% face value
  flagReason: string;
  riskScore: number;
  status: 'NEEDS_REVIEW' | 'FLAGGED' | 'SUSPENDED' | 'CLEARED';
  flaggedAt: string;
}

export interface Organizer {
  id: string;
  name: string;
  companyName: string;
  taxCode: string;
  email: string;
  phone: string;
  verifiedEventsCount: number;
  apiKey: string;
  webhookUrl: string;
  status: 'ACTIVE' | 'PENDING' | 'SUSPENDED';
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetEntity: string;
  targetId: string;
  details: string;
  ipAddress: string;
  timestamp: string;
}

/**
 * Seat Adjacency Detection & Classification Types (FE-5.2.5b / BR-G06)
 */
export type SeatAdjacencyStatus =
  | 'ADJACENT'              // Ghế liền kề (cùng hàng, số liên tiếp hoặc cùng chẵn/lẻ)
  | 'DIFFERENT_LOCATIONS'   // Vị trí khác nhau (khác Zone, khác Hàng, hoặc cách ghế)
  | 'GENERAL_ADMISSION'    // Vé tự do / đứng (GA)
  | 'SINGLE_SEAT'           // Vé đơn lẻ (1 vé duy nhất)
  | 'UNKNOWN';              // Không đủ thông tin vị trí

export interface SeatInfoInput {
  seatZone?: string | null;
  seatRow?: string | null;
  seatNumber?: string | number | null;
  seatInfo?: string | null;
  tierName?: string | null;
  raw?: string | null;
}

export interface ParsedSeat {
  zone: string;
  row: string;
  seatNumber: number | null;
  seatNumberRaw: string;
  isStanding: boolean;
  raw: string;
}

export interface SeatAdjacencyResult {
  isAdjacent: boolean;
  status: SeatAdjacencyStatus;
  badgeText: string;
  badgeSubtext?: string;
  badgeTone: 'success' | 'warning' | 'info' | 'neutral';
  commonZone: string | null;
  commonRow: string | null;
  seatNumbers: number[];
  parsedSeats: ParsedSeat[];
  reason: string;
  liquidityScore: 'HIGH' | 'MEDIUM' | 'LOW';
  liquidityNote: string;
}

/**
 * Copilot AI Assistant Types (US-13.4 / SCRUM-384 / SCRUM-388)
 */
export interface CopilotChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface CopilotChatRequest {
  message: string;
  conversationHistory?: CopilotChatMessage[];
  history?: CopilotChatMessage[];
  stream?: boolean;
}

export interface CopilotTicketItemDto {
  listingId: string;
  eventId: string;
  eventName: string;
  tierName: string;
  seatZone?: string | null;
  resalePrice: number;
  originalPrice: number;
  discountPercentage: number;
  eventStartAt: string;
  venue?: string | null;
  bundleId?: string | null;
  isBundleAllOrNothing?: boolean;
  bundleTotalTickets?: number;
  pairGroupId?: string | null;
  pairTotalPrice?: number | null;
  areSeatsAdjacent?: boolean | null;
}

export interface CopilotSupportActionDto {
  category: string;
  label: string;
  url: string;
}

export interface CopilotChatResponse {
  reply: string;
  suggestedTickets?: CopilotTicketItemDto[];
  hasViolation?: boolean;
  violationReason?: string | null;
  actionTaken?: string | null;
  isFallback?: boolean;
  supportAction?: CopilotSupportActionDto | null;
}

// ============================================================
// Customer Support (US-17.4)
// ============================================================

export enum SupportRequestCategory {
  PaymentNotReflected = 0,
  TicketLockedWhileListing = 1,
  EmailNotReceived = 2,
  SellerPayoutInquiry = 3,
  BuyerRefundInquiry = 4,
  Other = 5,
}

export enum SupportRequestStatus {
  Open = 0,
  InProgress = 1,
  EscalatedToAdmin = 3,
  Resolved = 4,
  Closed = 5,
}

export enum SupportResolutionCode {
  InformationProvided = 0,
  EmailResent = 1,
  TicketUnlocked = 2,
  TransferMatched = 3,
  RefundQueued = 4,
  ConvertedToDispute = 5,
  Duplicate = 6,
  Invalid = 7,
}

export interface SupportRequestMessageDto {
  id: string;
  senderId?: string | null;
  senderName: string;
  senderRole: string;
  content: string;
  attachmentUrl?: string | null;
  isInternal: boolean;
  createdAt: string;
}

export interface SupportRequestSummaryDto {
  id: string;
  code: string;
  category: SupportRequestCategory;
  status: SupportRequestStatus;
  subject: string;
  paymentReference?: string | null;
  relatedEscrowId?: string | null;
  relatedListingId?: string | null;
  relatedVerificationId?: string | null;
  relatedDisputeId?: string | null;
  userId: string;
  customerName: string;
  customerEmail: string;
  assignedStaffId?: string | null;
  assignedStaffName?: string | null;
  escalatedToAdmin: boolean;
  resolutionCode?: SupportResolutionCode | null;
  emailResendCount: number;
  reopenCount: number;
  createdAt: string;
  updatedAt: string;
  lastPublicStaffActivityAt?: string | null;
}

export interface SupportRequestDetailDto {
  id: string;
  code: string;
  category: SupportRequestCategory;
  status: SupportRequestStatus;
  subject: string;
  description: string;
  paymentReference?: string | null;
  relatedEscrowId?: string | null;
  relatedListingId?: string | null;
  relatedVerificationId?: string | null;
  relatedDisputeId?: string | null;
  attachmentUrl?: string | null;
  userId: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string | null;
  assignedStaffId?: string | null;
  assignedStaffName?: string | null;
  escalatedToAdmin: boolean;
  escalatedByStaffId?: string | null;
  resolutionCode?: SupportResolutionCode | null;
  resolutionSummary?: string | null;
  closedReason?: string | null;
  resolvedAt?: string | null;
  closedAt?: string | null;
  autoCloseAt?: string | null;
  canReopen?: boolean;
  emailResendCount: number;
  reopenCount: number;
  createdAt: string;
  updatedAt: string;
  messages: SupportRequestMessageDto[];
}

export interface StaffSupportTimelineStepDto {
  label: string;
  status: string;
  timestamp?: string | null;
  detail?: string | null;
}

export interface StaffSupportEscrowSummaryDto {
  escrowId: string;
  listingId: string;
  eventName: string;
  status: string;
  paymentReference?: string | null;
  totalBuyerPaid: number;
  netSellerPayout: number;
  unlockAt?: string | null;
  transferredAt?: string | null;
  transferReviewNote?: string | null;
  newTicketCode?: string | null;
  payoutStatus?: string | null;
  payoutRetryCount: number;
  payoutLastError?: string | null;
  maskedPayoutAccount?: string | null;
  payoutAccountName?: string | null;
  isUnlockSoonWarning: boolean;
}

export interface StaffSupportIncomingTransferDto {
  id: string;
  sePayTransactionId: number;
  bankReference: string;
  amount: number;
  amountDelta: number;
  content: string;
  matchStatus: string;
  refundStatus: string;
  transactionDate?: string | null;
}

export interface StaffSupportEmailRecordDto {
  id: string;
  recipientEmail: string;
  maskedRecipientEmail: string;
  subject: string;
  category: string;
  orderReference?: string | null;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  lastError?: string | null;
  nextRetryAt?: string | null;
  sentAt?: string | null;
  createdAt: string;
  isLinked: boolean;
  canResend: boolean;
  resendDisabledReason?: string | null;
}

export interface StaffSupportIssuedTicketTargetDto {
  escrowId: string;
  paymentReference?: string | null;
  ticketCode: string;
  maskedRecipientEmail: string;
}

export interface StaffSupportVerificationDto {
  verificationId: string;
  ticketCode: string;
  state: string;
  ageMinutes: number;
  minutesUntilAutoRelease: number;
  canUnlock: boolean;
  unlockDisabledReason?: string | null;
}

export interface StaffSupportDisputeSummaryDto {
  disputeId: string;
  disputeCode: string;
  status: string;
  resolution?: string | null;
  createdAt: string;
}

export interface StaffSupportActionEligibilityDto {
  canReplyPublic: boolean;
  publicReplyDisabledReason?: string | null;
  canResendEmail: boolean;
  resendEmailDisabledReason?: string | null;
  canSendIssuedTicketEmail: boolean;
  sendIssuedTicketEmailDisabledReason?: string | null;
  issuedTicketEmailTarget?: StaffSupportIssuedTicketTargetDto | null;
  canUnlockTicket: boolean;
  unlockTicketDisabledReason?: string | null;
  verificationServiceUnavailable: boolean;
}

export interface StaffSupportContext360Dto {
  timeline: StaffSupportTimelineStepDto[];
  escrow?: StaffSupportEscrowSummaryDto | null;
  incomingTransfers: StaffSupportIncomingTransferDto[];
  recentEmails: StaffSupportEmailRecordDto[];
  activeVerifications: StaffSupportVerificationDto[];
  relatedDispute?: StaffSupportDisputeSummaryDto | null;
  customerTotalOrders: number;
  customerTotalSupportRequests: number;
  customerTotalDisputes: number;
  eligibility: StaffSupportActionEligibilityDto;
}

export interface StaffSupportDetailDto {
  request: SupportRequestDetailDto;
  context: StaffSupportContext360Dto;
}

export interface CreateSupportRequestPayload {
  category: SupportRequestCategory;
  subject: string;
  description: string;
  relatedEscrowId?: string | null;
  relatedListingId?: string | null;
  relatedVerificationId?: string | null;
  paymentReference?: string | null;
  attachmentUrl?: string | null;
}

export interface ResendSupportEmailResponse {
  targetEmail: string;
  delivered: boolean;
  queuedForRetry: boolean;
  errorMessage?: string | null;
}





