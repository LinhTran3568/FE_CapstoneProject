import type {
  ConvertSupportToDisputeResponse,
  CreateSupportRequestPayload,
  ResendSupportEmailResponse,
  StaffSupportDetailDto,
  SupportRequestCategory,
  SupportRequestDetailDto,
  SupportRequestMessageDto,
  SupportRequestStatus,
  SupportRequestSummaryDto,
  SupportResolutionCode,
} from '@ticketshield/types';
import { axiosClient, httpClient } from './client';
import type { ApiResponse } from './client';

export const supportApi = {
  // ── Customer Endpoints ──
  create: async (payload: CreateSupportRequestPayload): Promise<SupportRequestDetailDto> => {
    return httpClient<SupportRequestDetailDto>('/support-requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  uploadAttachment: async (file: File): Promise<{ url: string }> => {
    const formData = new FormData();
    formData.append('file', file);
    const { data } = await axiosClient.post<ApiResponse<{ url: string }>>(
      '/support-requests/upload-attachment',
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
    if (!data.success || !data.data) {
      throw new Error(data.message || 'Attachment upload failed.');
    }
    return data.data;
  },

  getMine: async (): Promise<SupportRequestSummaryDto[]> => {
    return httpClient<SupportRequestSummaryDto[]>('/support-requests/mine', {
      method: 'GET',
    });
  },

  getDetail: async (id: string, after?: string, afterId?: string): Promise<SupportRequestDetailDto> => {
    const qs = new URLSearchParams();
    if (after) qs.append('after', after);
    if (afterId) qs.append('afterId', afterId);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return httpClient<SupportRequestDetailDto>(`/support-requests/${id}${query}`, {
      method: 'GET',
    });
  },

  reply: async (
    id: string,
    payload: { content: string; attachmentUrl?: string | null; confirmDisputeConvert?: boolean }
  ): Promise<SupportRequestMessageDto> => {
    return httpClient<SupportRequestMessageDto>(`/support-requests/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  performCustomerAction: async (
    id: string,
    payload: { action: 'Cancel' | 'ConfirmClosed' | 'Reopen' | 'ConfirmDisputeConvert'; reason?: string }
  ): Promise<SupportRequestDetailDto> => {
    return httpClient<SupportRequestDetailDto>(`/support-requests/${id}/actions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // ── Staff (Moderator / Admin) Endpoints ──
  getStaffQueue: async (params?: {
    status?: SupportRequestStatus | '';
    category?: SupportRequestCategory | '';
    search?: string;
  }): Promise<SupportRequestSummaryDto[]> => {
    const qs = new URLSearchParams();
    if (params?.status !== undefined && params.status !== '') {
      qs.append('status', String(params.status));
    }
    if (params?.category !== undefined && params.category !== '') {
      qs.append('category', String(params.category));
    }
    if (params?.search?.trim()) {
      qs.append('search', params.search.trim());
    }
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return httpClient<SupportRequestSummaryDto[]>(`/staff/support-requests${query}`, {
      method: 'GET',
    });
  },

  getStaffDetail: async (id: string, after?: string, afterId?: string): Promise<StaffSupportDetailDto> => {
    const qs = new URLSearchParams();
    if (after) qs.append('after', after);
    if (afterId) qs.append('afterId', afterId);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return httpClient<StaffSupportDetailDto>(`/staff/support-requests/${id}${query}`, {
      method: 'GET',
    });
  },

  staffReply: async (
    id: string,
    payload: { content: string; attachmentUrl?: string | null; isInternal?: boolean }
  ): Promise<SupportRequestMessageDto> => {
    return httpClient<SupportRequestMessageDto>(`/staff/support-requests/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateStaffStatus: async (
    id: string,
    payload: {
      action: 'Claim' | 'Release' | 'Escalate' | 'ReturnFromEscalation' | 'Resolve';
      reason?: string;
      resolutionCode?: SupportResolutionCode;
    }
  ): Promise<SupportRequestDetailDto> => {
    return httpClient<SupportRequestDetailDto>(`/staff/support-requests/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  resendEmail: async (
    id: string,
    payload: {
      mode: 'ResendRecord' | 'SendIssuedTicket';
      emailRecordId?: string | null;
      escrowId?: string | null;
    }
  ): Promise<ResendSupportEmailResponse> => {
    return httpClient<ResendSupportEmailResponse>(`/staff/support-requests/${id}/actions/resend-email`, {
      method: 'POST',
      body: JSON.stringify({
        mode: payload.mode,
        emailRecordId: payload.emailRecordId ?? null,
        escrowId: payload.escrowId ?? null,
      }),
    });
  },

  forceReleaseVerification: async (
    id: string,
    payload: { verificationId?: string | null; reason: string }
  ): Promise<string> => {
    return httpClient<string>(`/staff/support-requests/${id}/actions/release-verification`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  convertToDispute: async (
    id: string,
    payload: { reason: string }
  ): Promise<ConvertSupportToDisputeResponse> => {
    return httpClient<ConvertSupportToDisputeResponse>(
      `/staff/support-requests/${id}/actions/convert-to-dispute`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
};
