import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupportRequestMessageDto } from '@ticketshield/types';

type Cursor = { createdAt: string; id: string };

interface DetailAdapter<T> {
  fetch: (id: string, after?: string, afterId?: string) => Promise<T>;
  id: (detail: T) => string;
  messages: (detail: T) => SupportRequestMessageDto[];
  withMessages: (detail: T, messages: SupportRequestMessageDto[]) => T;
}

interface Selection<T> {
  id: string;
  detail?: T;
  cursor?: Cursor;
  running?: Promise<void>;
  pending?: 'full' | 'incremental';
}

export function useSupportDetail<T>(
  adapter: DetailAdapter<T>,
  onAccepted: ((detail: T) => void) | undefined,
  onError: () => void,
) {
  const current = useRef<Selection<T> | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<T | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const loadDetail = useCallback((id: string, incremental = false): Promise<void> => {
    const selection = current.current;
    if (!mounted.current || !selection || selection.id !== id) return Promise.resolve();

    if (!incremental || !selection.cursor) selection.pending = 'full';
    else selection.pending ??= 'incremental';
    if (selection.running) return selection.running;

    const drain = async () => {
      try {
        while (mounted.current && current.current === selection && selection.pending) {
          const cursor = selection.pending === 'incremental' ? selection.cursor : undefined;
          selection.pending = undefined;
          try {
            const incoming = await adapter.fetch(id, cursor?.createdAt, cursor?.id);
            if (!mounted.current || current.current !== selection) return;
            if (adapter.id(incoming).toLowerCase() !== id.toLowerCase()) {
              throw new Error('Unexpected support request.');
            }
            const received = adapter.messages(incoming);
            const combined = cursor && selection.detail
              ? new Map(adapter.messages(selection.detail).map(message => [message.id, message]))
              : new Map<string, SupportRequestMessageDto>();
            received.forEach(message => combined.set(message.id, message));
            const messages = [...combined.values()]
              .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
            const last = messages[messages.length - 1];
            selection.cursor = last ? { createdAt: last.createdAt, id: last.id } : undefined;
            selection.detail = adapter.withMessages(incoming, messages);
            setDetail(selection.detail);
            onAccepted?.(selection.detail);
          } catch {
            if (mounted.current && current.current === selection && !cursor) onError();
          } finally {
            if (mounted.current && current.current === selection) setLoadingDetail(false);
          }
        }
      } finally {
        selection.running = undefined;
      }
    };
    selection.running = drain();
    return selection.running;
  }, [adapter, onAccepted, onError]);

  const select = useCallback((id: string | null) => {
    const selection = current.current;
    if ((selection?.id ?? null) === id) return false;
    current.current = id ? { id } : null;
    setSelectedId(id);
    setDetail(null);
    setLoadingDetail(Boolean(id));
    if (id) void loadDetail(id);
    return true;
  }, [loadDetail]);

  const captureSelection = () => {
    const selection = current.current;
    return () => mounted.current && current.current === selection;
  };

  const actionId = detail && selectedId &&
    current.current?.detail === detail &&
    adapter.id(detail).toLowerCase() === selectedId.toLowerCase() ? selectedId : null;

  return { selectedId, detail, loadingDetail, loadDetail, select, captureSelection, actionId };
}
