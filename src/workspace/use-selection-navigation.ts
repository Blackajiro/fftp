import { useEffect, useRef } from "react";
import type { LocalEntry, RemoteEntry } from "../types";

type RemoteRow = { type: "parent"; token: string } | { type: "new-entry"; kind: "file" | "directory" } | { type: "entry"; entry: RemoteEntry };

interface Props {
  activePane: "local" | "remote";
  localEntries: LocalEntry[];
  localAnchor: number | null;
  setLocalAnchor: (index: number) => void;
  setLocalSelection: (paths: Set<string>) => void;
  remoteRows: RemoteRow[];
  remoteAnchor: number | null;
  setRemoteAnchor: (index: number) => void;
  setRemoteSelection: (tokens: Set<string>) => void;
  scrollRemoteTo: (index: number) => void;
}

export function useSelectionNavigation(props: Props) {
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      if (["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName ?? "") || document.activeElement?.getAttribute("contenteditable")) return;
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const current = latest.current;
      if (current.activePane === "local") {
        if (!current.localEntries.length) return;
        const index = Math.max(0, Math.min(current.localEntries.length - 1, (current.localAnchor ?? 0) + direction));
        const entry = current.localEntries[index];
        current.setLocalSelection(new Set([entry.path]));
        current.setLocalAnchor(index);
        document.querySelector(`[data-path="${CSS.escape(entry.path)}"]`)?.scrollIntoView({ block: "nearest" });
        return;
      }
      const entries = current.remoteRows.filter((row): row is { type: "entry"; entry: RemoteEntry } => row.type === "entry");
      if (!entries.length) return;
      const index = Math.max(0, Math.min(entries.length - 1, (current.remoteAnchor ?? 0) + direction));
      const entry = entries[index].entry;
      current.setRemoteSelection(new Set([entry.token]));
      current.setRemoteAnchor(index);
      const overallIndex = current.remoteRows.findIndex((row) => row.type === "entry" && row.entry.token === entry.token);
      if (overallIndex >= 0) current.scrollRemoteTo(overallIndex);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
