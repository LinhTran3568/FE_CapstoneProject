import { httpClient, axiosClient, API_CONFIG } from './client';
import type { ApiResponse } from './client';
import { getOrganizerApiBase } from './organizerStore.api';

export enum DisputeReasonCode {
  TicketInvalid = 0,
  DuplicateEntry = 1,
  FakeTicket = 2,
}

export interface CreateDisputeRequest {
  escrowId: string;
  reason: string;
  reasonCode?: DisputeReasonCode | number;
  ticketCode?: string;
  listingId?: string;
  /** Faulty tickets of a combo. Leave out to report the whole order. */
  ticketCodes?: string[];
}

export interface CreateDisputeResponse {
  disputeId: string;
  disputeCode: string;
  createdAt: string;
  disputedTicketCode?: string;
}

export interface AddDisputeEvidenceResponse {
  evidenceId: string;
}

export interface DisputeEvidenceDto {
  evidenceId: string;
  fileUrl: string;
  createdAt: string;
}

export interface GateScanDto {
  ticketCode: string;
  scannedAt: string;
  scanResult: string;
  gateName: string;
  scannerDeviceId?: string;
}

export interface DisputeListItemDto {
  disputeId: string;
  disputeCode: string;
  reasonCode: DisputeReasonCode | number;
  description: string;
  status: string;
  resolution?: string;
  refundAmount: number;
  buyerRefundAmount: number | null;
  sellerPayoutAmount: number | null;
  /** D10: status of the payout behind sellerPayoutAmount (Pending, Processing, Success, Failed). */
  sellerPayoutStatus?: string | null;
  /** BR-D06: nobody decided within 72 hours, so the system decided. */
  resolvedBySystem?: boolean;
  /** BR-D06: when admins were warned (48 hours without a decision). */
  escalatedAt?: string | null;
  /** BR-D06: when the system decides this open dispute if nobody does. */
  autoResolveAt?: string | null;
  /** Why the automatic decision could not be applied (staff must decide). */
  autoResolveError?: string | null;
  isPartialRefund: boolean;
  disputedTicketCode?: string;
  adminNotes?: string;
  recommendation?: string;
  organizerReviewStatus?: 'PENDING' | 'RESOLVED' | 'REFUND_RECOMMENDED' | 'REJECTED' | string | null;
  organizerForwardedAt?: string | null;
  organizerForwardNote?: string | null;
  organizerRespondedAt?: string | null;
  organizerResponseNote?: string | null;
  createdAt: string;
  resolvedAt?: string;
  transferredAt?: string;
  harvestedAt?: string;
  escrowId: string;
  totalBuyerPaid: number;
  eventTitle: string;
  ticketCode: string;
  buyerId: string;
  buyerName: string;
  buyerEmail: string;
  sellerId: string;
  sellerName: string;
  sellerEmail: string;
  evidences: DisputeEvidenceDto[];
  scans: GateScanDto[];
}

export interface DisputesOverviewDto {
  items: DisputeListItemDto[];
  totalCount: number;
  openCount: number;
  resolvedCount: number;
  rejectedCount: number;
}

export interface ResolveDisputeRequest {
  decision: 'Approve' | 'Reject' | 'ResolveReleaseSeller' | number;
  reason: string;
}

export type OrganizerDisputeDecision = 'RESOLVED' | 'REFUND_RECOMMENDED' | 'REJECTED';

export interface OrganizerDisputeItemDto {
  disputeId: string;
  disputeCode: string;
  status: string;
  resolution?: string | null;
  reasonCode: DisputeReasonCode | number;
  description: string;
  eventTitle: string;
  ticketCode: string;
  buyerName: string;
  buyerEmail: string;
  sellerName: string;
  totalBuyerPaid: number;
  createdAt: string;
  organizerReviewStatus?: 'PENDING' | OrganizerDisputeDecision | string | null;
  organizerForwardedAt?: string | null;
  organizerForwardNote?: string | null;
  organizerRespondedAt?: string | null;
  organizerResponseNote?: string | null;
  adminNotes?: string | null;
  scans: GateScanDto[];
  evidences?: DisputeEvidenceDto[];
}

export interface ResolveDisputeResponse {
  disputeStatus: string;
  escrowStatus: string;
}

export interface DisputeRecommendationResponse {
  recommendation?: string;
  transferredAt?: string;
  harvestedAt?: string;
  scans: GateScanDto[];
}

/** One step of the dispute timeline; `step` is SUBMITTED, GATE_LOG_CHECK or RESOLVED */
export interface DisputeTimelineStepDto {
  step: string;
  /** DONE, CURRENT, PENDING or SKIPPED */
  state: string;
  at?: string | null;
}

export interface DisputeMoneyDto {
  /** REFUND (buyer) or PAYOUT (seller) */
  kind: string;
  amount: number;
  status: string;
  processedAt?: string | null;
}

/**
 * GET /api/v1/disputes/my-disputes/{id} → backend `MyDisputeProgressDto`.
 * Only holds what the buyer or seller may see.
 */
export interface MyDisputeProgressDto {
  disputeId: string;
  disputeCode: string;
  /** BUYER or SELLER */
  viewerRole: string;
  reasonCode: DisputeReasonCode | number;
  /** OPEN, RESOLVED or REJECTED */
  status: string;
  createdAt: string;
  /** Only sent to the buyer */
  description?: string | null;
  timeline: DisputeTimelineStepDto[];
  /** REFUND_BUYER, RESOLVED_BY_ORGANIZER, or RELEASE_SELLER once decided */
  outcome?: string | null;
  resolutionMessage?: string | null;
  resolutionNote?: string | null;
  organizerReviewStatus?: string | null;
  organizerResponseNote?: string | null;
  money?: DisputeMoneyDto | null;
}

export const disputesApi = {
  /**
   * Submit a dispute for an Escrow transaction
   */
  createDispute: async (payload: CreateDisputeRequest): Promise<CreateDisputeResponse> => {
    return await httpClient<CreateDisputeResponse>('/disputes', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  /**
   * Upload an evidence image for a created dispute
   */
  addEvidence: async (disputeId: string, file: File): Promise<AddDisputeEvidenceResponse> => {
    const formData = new FormData();
    formData.append('file', file);

    // axiosClient defaults to 'application/json', which makes axios turn FormData into JSON
    // and the API answers 415. Multipart lets the browser send the file with its boundary.
    const response = await axiosClient.post<ApiResponse<AddDisputeEvidenceResponse>>(
      `${API_CONFIG.baseURL}/disputes/${disputeId}/evidence`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );

    if (!response.data.success) {
      throw new Error(response.data.message || 'Failed to upload evidence image');
    }
    return response.data.data;
  },

  /**
   * Get list of all dispute dossiers and status statistics for Admin / Moderator console
   */
  getDisputes: async (status?: string, searchKeyword?: string): Promise<DisputesOverviewDto> => {
    const params = new URLSearchParams();
    if (status && status !== 'ALL') params.append('status', status);
    if (searchKeyword) params.append('searchKeyword', searchKeyword);

    const queryStr = params.toString();
    const url = `/disputes${queryStr ? `?${queryStr}` : ''}`;
    return await httpClient<DisputesOverviewDto>(url);
  },

  /**
   * Get system recommendation and automated BTC gate access logs snapshot
   */
  getRecommendation: async (disputeId: string): Promise<DisputeRecommendationResponse> => {
    return await httpClient<DisputeRecommendationResponse>(`/disputes/${disputeId}/recommendation`);
  },

  /**
   * Submit dispute verdict decision (Approve = Refund Buyer, ResolveReleaseSeller = Resolved with Organizer & Release to Seller, Reject = Reject Claim & Release to Seller)
   */
  resolveDispute: async (disputeId: string, payload: ResolveDisputeRequest): Promise<ResolveDisputeResponse> => {
    const decisionCode =
      typeof payload.decision === 'number'
        ? payload.decision
        : payload.decision === 'Approve'
          ? 0
          : payload.decision === 'ResolveReleaseSeller'
            ? 2
            : 1;
    const body: Record<string, unknown> = {
      decision: decisionCode,
      reason: payload.reason,
    };
    return await httpClient<ResolveDisputeResponse>(`/disputes/${disputeId}/resolution`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  /**
   * Admin / Moderator forwards an open dispute to the Event Organizer Portal for investigation
   */
  forwardToOrganizer: async (disputeId: string, note?: string): Promise<OrganizerDisputeItemDto> => {
    return await httpClient<OrganizerDisputeItemDto>(`/disputes/${disputeId}/forward-organizer`, {
      method: 'POST',
      body: JSON.stringify({ note: note || '' }),
    });
  },

  /**
   * Organizer Portal fetches all disputes forwarded to the Event Organizer
   * via MockOrganizer server-to-server proxy (keeps organizer API key off the browser).
   */
  getOrganizerQueue: async (): Promise<OrganizerDisputeItemDto[]> => {
    const response = await fetch(`${getOrganizerApiBase()}/disputes`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || (payload && payload.success === false)) {
      throw new Error(payload?.message || `Failed to load organizer dispute queue (${response.status})`);
    }
    return (payload?.data ?? payload ?? []) as OrganizerDisputeItemDto[];
  },

  /**
   * Event Organizer submits investigation finding / resolution back to TicketShield Admin
   * via MockOrganizer server-to-server proxy.
   */
  submitOrganizerResponse: async (
    disputeId: string,
    decision: OrganizerDisputeDecision,
    note: string
  ): Promise<OrganizerDisputeItemDto> => {
    const response = await fetch(`${getOrganizerApiBase()}/disputes/${disputeId}/response`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ decision, note }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || (payload && payload.success === false)) {
      throw new Error(payload?.message || `Failed to submit organizer response (${response.status})`);
    }
    return (payload?.data ?? payload) as OrganizerDisputeItemDto;
  },

  /**
   * Progress of one dispute for the buyer or the seller of that sale
   */
  getMyDisputeProgress: async (disputeId: string): Promise<MyDisputeProgressDto> => {
    return await httpClient<MyDisputeProgressDto>(`/disputes/my-disputes/${disputeId}`);
  },

  /**
   * Fetch evidence image as Blob to support authenticated image preview without exposing bearer token in img tag
   */
  getEvidenceBlob: async (disputeId: string, evidenceId: string): Promise<Blob> => {
    const response = await axiosClient.get(`${API_CONFIG.baseURL}/disputes/${disputeId}/evidence/${evidenceId}`, {
      responseType: 'blob',
    });
    return response.data;
  },

  /**
   * URL via MockOrganizer server-to-server proxy to view buyer evidence images on forwarded disputes
   */
  getOrganizerEvidenceUrl: (disputeId: string, evidenceId: string): string => {
    return `${getOrganizerApiBase()}/disputes/${disputeId}/evidence/${evidenceId}`;
  },
};
