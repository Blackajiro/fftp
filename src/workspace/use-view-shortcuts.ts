import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";

type ViewMode = "file" | "split" | "terminal" | "local";
type ActivePane = "local" | "remote";

interface Props {
  isActive: boolean;
  activePane: ActivePane;
  setMode: (mode: ViewMode) => void;
  openLocalSearch: () => void;
  openRemoteSearch: () => void;
}

export function useViewShortcuts({ isActive, activePane, setMode, openLocalSearch, openRemoteSearch }: Props) {
  const actions = useRef({ setMode, openLocalSearch, openRemoteSearch });
  actions.current = { setMode, openLocalSearch, openRemoteSearch };
  useEffect(() => {
    if (!isActive) return;
    const unlistens = [
      listen("menu-view-file", () => actions.current.setMode("file")),
      listen("menu-view-split", () => actions.current.setMode("split")),
      listen("menu-view-terminal", () => actions.current.setMode("terminal")),
      listen("menu-view-local", () => actions.current.setMode("local")),
    ];
    return () => { void Promise.all(unlistens).then((stops) => stops.forEach((stop) => stop())); };
  }, [isActive]);

  useEffect(() => {
    const handleFind = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key !== "f") return;
      event.preventDefault();
      activePane === "local" ? actions.current.openLocalSearch() : actions.current.openRemoteSearch();
    };
    window.addEventListener("keydown", handleFind);
    return () => window.removeEventListener("keydown", handleFind);
  }, [activePane]);
}
