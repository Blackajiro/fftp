import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import type { Dispatch, SetStateAction } from "react";
import type { TransferEvent, TransferQueueItem } from "../types";

export function useTransferEvents(
  connectionId: string,
  setTransferQueue: Dispatch<SetStateAction<TransferQueueItem[]>>,
) {
  useEffect(() => {
    let active = true;
    const unlisteners: (() => void)[] = [];

    const subscribe = async () => {
      const stopStart = await listen<TransferEvent>("transfer-start", ({ payload }) => {
        if (!active || payload.connectionId !== connectionId || !payload.fileName || payload.totalBytes === undefined || !payload.kind) return;
        setTransferQueue((current) => {
          const existing = current.find((item) => item.id === payload.transferId);
          if (existing) return current.map((item) => item.id === payload.transferId
            ? { ...item, fileName: payload.fileName!, size: payload.totalBytes!, status: "transferring" }
            : item);
          return [...current, {
            id: payload.transferId, fileName: payload.fileName!, localPath: "", remotePath: "", kind: payload.kind!,
            status: "transferring", size: payload.totalBytes!, bytesWritten: 0, speed: 0,
          }];
        });
      });
      unlisteners.push(stopStart);

      const stopProgress = await listen<TransferEvent>("transfer-progress", ({ payload }) => {
        if (!active || payload.connectionId !== connectionId || payload.bytesWritten === undefined || payload.speed === undefined) return;
        setTransferQueue((current) => current.map((item) => item.id === payload.transferId
          ? { ...item, bytesWritten: payload.bytesWritten!, speed: payload.speed!, status: payload.bytesWritten! >= item.size && item.size > 0 ? "completed" : "transferring" }
          : item));
      });
      unlisteners.push(stopProgress);
    };

    void subscribe();
    return () => { active = false; unlisteners.forEach((unlisten) => unlisten()); };
  }, [connectionId, setTransferQueue]);
}
