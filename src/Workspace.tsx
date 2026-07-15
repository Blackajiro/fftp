import { useEffect, useRef, useState, useMemo } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { createColumnHelper, getCoreRowModel, getSortedRowModel, useReactTable, type SortingState } from "@tanstack/react-table";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { Button } from "react-aria-components";
import { Download, FilePlus, Folder, FolderPlus, Pencil, Trash2, Unplug, Upload, Copy, Clipboard, Scissors, TerminalSquare, ShieldCheck } from "lucide-react";
import { backend } from "./api";
import { completedKeys } from "./transfer-outcomes";
import { formatBytes, resolveDownloadConflict as resolveDownloadConflictState } from "./file-manager-utils";
import type { ConnectionProfile, DirectoryListing, RemoteEntry, LocalEntry, ConflictItem, DownloadConflictStrategy, TransferQueueItem } from "./types";
import Terminal from "./Terminal";
import { getProfileIcon } from "./icons";
import { useTransferEvents } from "./workspace/use-transfer-events";
import { useViewShortcuts } from "./workspace/use-view-shortcuts";
import { useSelectionNavigation } from "./workspace/use-selection-navigation";
import { LocalFilesPanel } from "./workspace/local-files-panel";
import { RemoteFilesPanel } from "./workspace/remote-files-panel";
import { RemoteOperationDialogs } from "./workspace/remote-operation-dialogs";

interface Props {
  id: string;
  homeToken: string;
  profile: ConnectionProfile;
  onDisconnect: () => void;
  isActive: boolean;
  sidebarCollapsed: boolean;
  showHiddenFiles: boolean;
  confirmBeforeDelete: boolean;
  defaultViewMode: "file" | "split" | "terminal" | "local";
  usesInsecureCredentialStorage: boolean;
  showToast: (message: string, type: "success" | "error" | "info") => void;
}

const column = createColumnHelper<RemoteEntry>();
const columns = [
  column.accessor("name", { header: "Name" }),
  column.accessor("size", { header: "Size" }),
  column.accessor("modified", { header: "Modified" }),
  column.accessor("permissions", { header: "Permissions" })
];
type DownloadResolution = DownloadConflictStrategy | "skip";
type DownloadCandidate = { remoteToken: string; fileName: string; destination: string; size: number; conflict: boolean };
type FileContextMenu =
  | { x: number; y: number; isLocal: true; target: LocalEntry | null }
  | { x: number; y: number; isLocal: false; target: RemoteEntry | null };

export default function Workspace({ id, homeToken, profile, onDisconnect, isActive, sidebarCollapsed, showHiddenFiles, confirmBeforeDelete, defaultViewMode, usesInsecureCredentialStorage, showToast }: Props) {
  const [listing, setListing] = useState<DirectoryListing>();
  const [loading, setLoading] = useState(false);
  const [selectedToken, setSelectedToken] = useState(homeToken);
  const selectedTokenRef = useRef(homeToken);

  // Selection states
  const [selectedTokens, setSelectedTokens] = useState<Set<string>>(new Set());
  const [localSelectedPaths, setLocalSelectedPaths] = useState<Set<string>>(new Set());
  const [remoteAnchor, setRemoteAnchor] = useState<number | null>(null);
  const [localAnchor, setLocalAnchor] = useState<number | null>(null);

  // Clipboard state for Cut/Copy/Paste operations
  interface ClipboardContent {
    isLocal: boolean;
    isCut: boolean;
    entries: Array<{ pathOrToken: string; name: string; isDirectory: boolean }>;
  }
  const [clipboard, setClipboard] = useState<ClipboardContent | null>(null);

  // Context Menu state
  const [contextMenu, setContextMenu] = useState<FileContextMenu | null>(null);

  // Drag and Drop hover folder highlight state
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);

  // Drag hover parent state and ref
  const [dragHoverActive, setDragHoverActive] = useState<"local-parent" | "remote-parent" | null>(null);
  const dragHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Inline edit states
  const [editingToken, setEditingToken] = useState<string | null>(null);
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [creatingNewEntry, setCreatingNewEntry] = useState<{ isLocal: boolean; kind: "file" | "directory" } | null>(null);

  const setError = (msg: string | undefined) => {
    if (msg) {
      showToast(msg, "error");
    }
  };
  const [draggingLocal, setDraggingLocal] = useState(false);
  const [draggingRemote, setDraggingRemote] = useState(false);
  const [localPointerDrag, setLocalPointerDrag] = useState<{ paths: string[]; x: number; y: number } | null>(null);
  const [remotePointerDrag, setRemotePointerDrag] = useState<{ tokens: string[]; x: number; y: number } | null>(null);
  const [mode, setMode] = useState<"file" | "split" | "terminal" | "local">(defaultViewMode);
  const [sorting, setSorting] = useState<SortingState>([{ id: "name", desc: false }]);

  // Conflict resolution states
  const [conflictQueue, setConflictQueue] = useState<ConflictItem[]>([]);
  const [activeConflict, setActiveConflict] = useState<ConflictItem | null>(null);
  const [uploadTask, setUploadTask] = useState<{
    paths: string[];
    targetToken: string;
    resolutions: Record<string, "replace" | "skip">;
    resolve: (completed: Set<string>) => void;
  } | null>(null);
  const [downloadTask, setDownloadTask] = useState<{
    candidates: DownloadCandidate[];
    resolutions: Record<string, DownloadResolution>;
    resolve: (completed: Set<string>) => void;
  } | null>(null);
  const [permissionEditor, setPermissionEditor] = useState<{ entry: RemoteEntry; mode: number } | null>(null);

  // Transfer Queue States
  const [transferQueue, setTransferQueue] = useState<TransferQueueItem[]>([]);
  const [showQueueDetails, setShowQueueDetails] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [activePane, setActivePane] = useState<"local" | "remote">("remote");
  const [deleteConfirmation, setDeleteConfirmation] = useState<{ isLocal: boolean; items: Array<LocalEntry | RemoteEntry> } | null>(null);
  const [showLocalSearch, setShowLocalSearch] = useState(false);
  const [localSearchQuery, setLocalSearchQuery] = useState("");
  const localSearchInputRef = useRef<HTMLInputElement>(null);

  const [showRemoteSearch, setShowRemoteSearch] = useState(false);
  const [remoteSearchQuery, setRemoteSearchQuery] = useState("");
  const remoteSearchInputRef = useRef<HTMLInputElement>(null);
  const localPointerDragMovedRef = useRef(false);
  const remotePointerDragMovedRef = useRef(false);
  const remotePointerDragNavigatedRef = useRef(false);
  const remoteDragNavigationTargetRef = useRef<string | null>(null);
  const pointerDragCancelledRef = useRef(false);

  // Resizable split state
  const [splitWidth, setSplitWidth] = useState(50);
  const [resizing, setResizing] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement>(null);

  // Local PC file manager state
  const [localPath, setLocalPath] = useState("");
  const [localEntries, setLocalEntries] = useState<LocalEntry[]>([]);
  const [localLoading, setLocalLoading] = useState(false);

  const localSeparator = localPath.includes("\\") ? "\\" : "/";

  const moveLocalPaths = async (paths: string[], destination: string) => {
    const results = await Promise.allSettled(paths.map((path) => backend.localMoveEntry(path, destination)));
    const failed = results.find((result) => result.status === "rejected");
    if (failed?.status === "rejected") setError(String(failed.reason));
    await loadLocal(localPath);
  };

  const beginLocalPointerDrag = (event: React.PointerEvent, entry: LocalEntry) => {
    if (event.button !== 0 || editingPath === entry.path) return;
    const paths = localSelectedPaths.has(entry.path) ? Array.from(localSelectedPaths) : [entry.path];
    if (event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      void invoke("start_drag_files", { paths }).catch((error) => setError(String(error)));
      return;
    }
    const origin = { x: event.clientX, y: event.clientY };
    pointerDragCancelledRef.current = false;
    let dragging = false;

    const onMove = (moveEvent: PointerEvent) => {
      if (pointerDragCancelledRef.current) return;
      if (!dragging && Math.hypot(moveEvent.clientX - origin.x, moveEvent.clientY - origin.y) < 6) return;
      dragging = true;
      localPointerDragMovedRef.current = true;
      const target = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const remoteDirectory = target?.closest<HTMLElement>('.files-pane .file-row[data-kind="directory"]');
      const localDirectory = target?.closest<HTMLElement>('.local-pane .file-row[data-kind="directory"]');
      setDragOverFolder(mode === "local" ? remoteDirectory?.dataset.token ?? null : localDirectory?.dataset.path ?? null);
      setLocalPointerDrag({ paths, x: moveEvent.clientX, y: moveEvent.clientY });
    };

    const onUp = (upEvent: PointerEvent) => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      const target = document.elementFromPoint(upEvent.clientX, upEvent.clientY);
      const remoteDirectory = target?.closest<HTMLElement>('.files-pane .file-row[data-kind="directory"]');
      const localDirectory = target?.closest<HTMLElement>('.local-pane .file-row[data-kind="directory"]');
      const remoteDestination = remoteDirectory?.dataset.token ?? (target?.closest(".files-pane") ? selectedTokenRef.current : null);
      const localDestination = localDirectory?.dataset.path ?? (target?.closest(".local-pane") ? localPath : null);
      setLocalPointerDrag(null);
      setDragOverFolder(null);
      if (!pointerDragCancelledRef.current && dragging && mode === "local" && remoteDestination) void uploadPaths(paths, remoteDestination);
      else if (!pointerDragCancelledRef.current && dragging && mode !== "local" && localDestination) void moveLocalPaths(paths, localDestination);
      window.setTimeout(() => { localPointerDragMovedRef.current = false; }, 0);
    };

    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp, { once: true });
  };

  const moveRemoteTokens = async (tokens: string[], destinationToken: string) => {
    const results = await Promise.allSettled(
      tokens.filter((token) => token !== destinationToken).map((token) => backend.moveRemoteEntry(id, token, destinationToken))
    );
    const failed = results.find((result) => result.status === "rejected");
    if (failed?.status === "rejected") setError(String(failed.reason));
    await load(selectedTokenRef.current);
  };

  const beginRemotePointerDrag = (event: React.PointerEvent, entry: RemoteEntry) => {
    if (event.button !== 0 || editingToken === entry.token) return;
    const tokens = selectedTokens.has(entry.token) ? Array.from(selectedTokens) : [entry.token];
    remotePointerDragNavigatedRef.current = false;
    remoteDragNavigationTargetRef.current = null;
    const origin = { x: event.clientX, y: event.clientY };
    pointerDragCancelledRef.current = false;
    let dragging = false;

    const onMove = (moveEvent: PointerEvent) => {
      if (pointerDragCancelledRef.current) return;
      if (!dragging && Math.hypot(moveEvent.clientX - origin.x, moveEvent.clientY - origin.y) < 6) return;
      dragging = true;
      remotePointerDragMovedRef.current = true;
      const target = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const parent = target?.closest<HTMLElement>('.file-row[data-parent-token]');
      const directory = target?.closest<HTMLElement>('.file-row[data-kind="directory"]');
      const navigationToken = parent?.dataset.parentToken ?? directory?.dataset.token;
      if (navigationToken && navigationToken !== remoteDragNavigationTargetRef.current) {
        if (dragHoverTimerRef.current) clearTimeout(dragHoverTimerRef.current);
        remoteDragNavigationTargetRef.current = navigationToken;
        if (parent) setDragHoverActive("remote-parent");
        dragHoverTimerRef.current = setTimeout(() => {
          remotePointerDragNavigatedRef.current = true;
          void load(navigationToken);
          setDragHoverActive(null);
          dragHoverTimerRef.current = null;
        }, 2000);
      } else if (!navigationToken && dragHoverTimerRef.current) {
        clearTimeout(dragHoverTimerRef.current);
        dragHoverTimerRef.current = null;
        remoteDragNavigationTargetRef.current = null;
        setDragHoverActive(null);
      }
      setDragOverFolder(directory?.dataset.token ?? null);
      setRemotePointerDrag({ tokens, x: moveEvent.clientX, y: moveEvent.clientY });
    };

    const onUp = (upEvent: PointerEvent) => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      if (dragHoverTimerRef.current) {
        clearTimeout(dragHoverTimerRef.current);
        dragHoverTimerRef.current = null;
      }
      remoteDragNavigationTargetRef.current = null;
      const target = document.elementFromPoint(upEvent.clientX, upEvent.clientY);
      const parent = target?.closest<HTMLElement>('.file-row[data-parent-token]');
      const directory = target?.closest<HTMLElement>('.file-row[data-kind="directory"]');
      const destination = remotePointerDragNavigatedRef.current
        ? selectedTokenRef.current
        : directory?.dataset.token ?? parent?.dataset.parentToken ?? (target?.closest(".files-pane") ? selectedTokenRef.current : null);
      setRemotePointerDrag(null);
      setDragOverFolder(null);
      setDragHoverActive(null);
      if (!pointerDragCancelledRef.current && dragging && destination) void moveRemoteTokens(tokens, destination);
      window.setTimeout(() => { remotePointerDragMovedRef.current = false; }, 0);
    };

    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp, { once: true });
  };

  useEffect(() => {
    const cancelPointerDrag = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || (!localPointerDrag && !remotePointerDrag)) return;
      event.preventDefault();
      pointerDragCancelledRef.current = true;
      if (dragHoverTimerRef.current) clearTimeout(dragHoverTimerRef.current);
      dragHoverTimerRef.current = null;
      remoteDragNavigationTargetRef.current = null;
      setDragHoverActive(null);
      setDragOverFolder(null);
      setLocalPointerDrag(null);
      setRemotePointerDrag(null);
    };
    window.addEventListener("keydown", cancelPointerDrag, true);
    return () => window.removeEventListener("keydown", cancelPointerDrag, true);
  }, [localPointerDrag, remotePointerDrag]);

  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);

  const tableData = useMemo(() => {
    let entries = listing?.entries ?? [];
    if (!showHiddenFiles) {
      entries = entries.filter(e => !e.name.startsWith("."));
    }
    if (remoteSearchQuery) {
      const q = remoteSearchQuery.toLowerCase();
      entries = entries.filter(e => e.name.toLowerCase().includes(q));
    }
    return entries;
  }, [listing?.entries, showHiddenFiles, remoteSearchQuery]);

  const displayedLocalEntries = useMemo(() => {
    let entries = showHiddenFiles ? localEntries : localEntries.filter(e => !e.name.startsWith("."));
    if (localSearchQuery) {
      const q = localSearchQuery.toLowerCase();
      entries = entries.filter(e => e.name.toLowerCase().includes(q));
    }
    return entries;
  }, [localEntries, showHiddenFiles, localSearchQuery]);

  const table = useReactTable({
    data: tableData,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel()
  });

  const rows: Array<{ type: "parent"; token: string } | { type: "new-entry"; kind: "file" | "directory" } | { type: "entry"; entry: RemoteEntry }> = [
    ...(listing?.parentToken ? [{ type: "parent" as const, token: listing.parentToken }] : []),
    ...(!creatingNewEntry?.isLocal && creatingNewEntry ? [{ type: "new-entry" as const, kind: creatingNewEntry.kind }] : []),
    ...table.getRowModel().rows.map((row) => ({ type: "entry" as const, entry: row.original }))
  ];

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollElement,
    estimateSize: () => 34,
    overscan: 12
  });

  const getSelectedEntries = (): RemoteEntry[] => {
    if (!listing) return [];
    return listing.entries.filter((e) => selectedTokens.has(e.token));
  };

  const getLocalSelectedEntries = (): LocalEntry[] => {
    return displayedLocalEntries.filter((e) => localSelectedPaths.has(e.path));
  };

  const load = async (token = selectedToken) => {
    const startTime = Date.now();
    try {
      setError(undefined);
      setLoading(true);
      const next = await backend.listDirectory(id, token);

      const elapsed = Date.now() - startTime;
      if (elapsed < 400) {
        await new Promise((resolve) => setTimeout(resolve, 400 - elapsed));
      }

      setListing(next);
      setSelectedToken(next.token);
      selectedTokenRef.current = next.token;
      setSelectedTokens(new Set());
      setRemoteAnchor(null);
      setDragOverFolder(null);
      setDragHoverActive(null);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setLoading(false);
    }
  };

  const loadPath = async (path: string) => {
    try {
      setError(undefined);
      setLoading(true);
      const next = await backend.listDirectoryPath(id, path);
      setListing(next);
      setSelectedToken(next.token);
      selectedTokenRef.current = next.token;
      setSelectedTokens(new Set());
      setRemoteAnchor(null);
      setDragOverFolder(null);
      setDragHoverActive(null);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setLoading(false);
    }
  };

  const loadLocal = async (path: string) => {
    try {
      setLocalLoading(true);
      const entries = await backend.localListDirectory(path);
      setLocalPath(path);
      setLocalEntries(entries);
      setLocalSelectedPaths(new Set());
      setLocalAnchor(null);
      setDragOverFolder(null);
      setDragHoverActive(null);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setLocalLoading(false);
    }
  };

  useEffect(() => { void load(homeToken); }, [homeToken]);

  useEffect(() => {
    const handleGlobalDragEnd = () => {
      setDragOverFolder(null);
      setDragHoverActive(null);
      if (dragHoverTimerRef.current) {
        clearTimeout(dragHoverTimerRef.current);
        dragHoverTimerRef.current = null;
      }
    };
    window.addEventListener("dragend", handleGlobalDragEnd);
    window.addEventListener("drop", handleGlobalDragEnd);

    return () => {
      window.removeEventListener("dragend", handleGlobalDragEnd);
      window.removeEventListener("drop", handleGlobalDragEnd);
      if (dragHoverTimerRef.current) {
        clearTimeout(dragHoverTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    backend.localGetHomeDir()
      .then((home) => {
        setLocalPath(home);
        void loadLocal(home);
      })
      .catch((e) => console.error(e));
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === "enter" || event.payload.type === "over") {
        const { x, y } = event.payload.position;
        const logicalX = x / window.devicePixelRatio;
        const logicalY = y / window.devicePixelRatio;
        const elem = document.elementFromPoint(logicalX, logicalY);

        const isLocalPane = !!elem?.closest(".local-pane");
        const isRemotePane = !!elem?.closest(".files-pane");

        if (isLocalPane) {
          setDraggingLocal(true);
          setDraggingRemote(false);
        } else if (isRemotePane) {
          setDraggingRemote(true);
          setDraggingLocal(false);
        } else {
          setDraggingLocal(false);
          setDraggingRemote(false);
        }
      }
      if (event.payload.type === "leave") {
        setDraggingLocal(false);
        setDraggingRemote(false);
      }
      if (event.payload.type === "drop") {
        setDraggingLocal(false);
        setDraggingRemote(false);
        const { x, y } = event.payload.position;
        const logicalX = x / window.devicePixelRatio;
        const logicalY = y / window.devicePixelRatio;
        const elem = document.elementFromPoint(logicalX, logicalY);

        const isLocalPane = !!elem?.closest(".local-pane");
        const isRemotePane = !!elem?.closest(".files-pane");

        const targetRow = elem?.closest(".file-row");
        const targetKind = targetRow?.getAttribute("data-kind");
        const paths = event.payload.paths;

        if (isLocalPane) {
          const targetPath = (targetKind === "directory") ? targetRow?.getAttribute("data-path") : null;
          const dest = targetPath || localPath;
          if (paths && paths.length > 0) Promise.all(paths.map((src) => backend.localCopyEntry(src, dest, false)))
            .then(() => void loadLocal(localPath)).catch((error) => setError(`Could not import files: ${String(error)}`));
        } else if (isRemotePane) {
          const targetToken = (targetKind === "directory") ? targetRow?.getAttribute("data-token") : null;
          const dest = targetToken || selectedTokenRef.current;
          if (paths && paths.length > 0) {
            void uploadPaths(paths, dest);
          }
        }
      }
    }).then((stop) => { if (disposed) stop(); else unlisten = stop; });
    return () => { disposed = true; unlisten?.(); };
  }, [id, localPath]);

  useTransferEvents(id, setTransferQueue);

  const handleTogglePause = async () => {
    const next = !isPaused;
    await backend.pauseAllTransfers(next);
    setIsPaused(next);
    setTransferQueue((prev) =>
      prev.map((item) =>
        item.status === "transferring" || item.status === "pending"
          ? { ...item, status: next ? "paused" : "transferring" }
          : item.status === "paused" && !next
          ? { ...item, status: "transferring" }
          : item
      )
    );
  };

  const handleCancelTransfer = async (transferId: string) => {
    await backend.cancelTransfer(transferId);
    setTransferQueue((prev) =>
      prev.map((item) =>
        item.id === transferId
          ? { ...item, status: "failed" as const, error: "Cancelled by user" }
          : item
      )
    );
  };

  const handleCancelAllTransfers = async () => {
    await backend.cancelAllTransfers();
    setIsPaused(false);
    setTransferQueue((prev) =>
      prev.map((item) =>
        item.status === "transferring" || item.status === "pending" || item.status === "paused"
          ? { ...item, status: "failed" as const, error: "Cancelled by user" }
          : item
      )
    );
  };

  useEffect(() => {
    setMode(defaultViewMode);
  }, [defaultViewMode]);

  useViewShortcuts({
    isActive,
    activePane,
    setMode,
    openLocalSearch: () => {
      setShowLocalSearch(true);
      setTimeout(() => { localSearchInputRef.current?.focus(); localSearchInputRef.current?.select(); }, 50);
    },
    openRemoteSearch: () => {
      setShowRemoteSearch(true);
      setTimeout(() => { remoteSearchInputRef.current?.focus(); remoteSearchInputRef.current?.select(); }, 50);
    },
  });

  useSelectionNavigation({
    activePane, localEntries: displayedLocalEntries, localAnchor, setLocalAnchor, setLocalSelection: setLocalSelectedPaths,
    remoteRows: rows, remoteAnchor, setRemoteAnchor, setRemoteSelection: setSelectedTokens,
    scrollRemoteTo: (index) => rowVirtualizer.scrollToIndex(index),
  });

  // Click outside to close context menu
  useEffect(() => {
    const handleGlobalClick = () => {
      setContextMenu(null);
    };
    window.addEventListener("click", handleGlobalClick);
    return () => window.removeEventListener("click", handleGlobalClick);
  }, []);

  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    setResizing(true);
    const startX = e.clientX;
    const container = splitContainerRef.current;
    if (!container) return;
    const containerWidth = container.getBoundingClientRect().width;
    const startLeftWidth = (splitWidth / 100) * containerWidth;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const newLeftWidth = Math.max(150, Math.min(containerWidth - 150, startLeftWidth + deltaX));
      setSplitWidth((newLeftWidth / containerWidth) * 100);
    };

    const handleMouseUp = () => {
      setResizing(false);
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
  };

  const executeResolvedUpload = async (task: NonNullable<typeof uploadTask>) => {
    const toUpload = task.paths.filter((p) => task.resolutions[p] !== "skip");
    if (!toUpload.length) {
      setUploadTask(null);
      task.resolve(new Set());
      return new Set<string>();
    }

    const items = toUpload.map((localPath) => {
      const transferId = crypto.randomUUID();
      const fileName = localPath.split(/[/\\]/).pop() || "file";
      return {
        transferId,
        localPath,
        fileName,
        item: {
          id: transferId,
          fileName,
          localPath,
          remotePath: task.targetToken,
          kind: "upload" as const,
          status: "pending" as const,
          size: 0,
          bytesWritten: 0,
          speed: 0,
        }
      };
    });

    setTransferQueue((prev) => [...prev, ...items.map(i => i.item)]);

    const results = await Promise.allSettled(
      items.map(async ({ transferId, localPath }) => {
        const strategy = task.resolutions[localPath] || "replace";
        try {
          await backend.uploadFile(id, localPath, task.targetToken, strategy, transferId);
          setTransferQueue((prev) =>
            prev.map((item) => (item.id === transferId ? { ...item, status: "completed" as const } : item))
          );
        } catch (err) {
          setTransferQueue((prev) =>
            prev.map((item) => (item.id === transferId ? { ...item, status: "failed" as const, error: String(err) } : item))
          );
          throw err;
        }
      })
    );

    const completed = completedKeys(items, results, (item) => item.localPath);
    const failed = results.find((result) => result.status === "rejected");
    if (failed?.status === "rejected") {
      setError(String(failed.reason));
    } else {
      await load(selectedTokenRef.current);
    }

    setUploadTask(null);
    task.resolve(completed);
    return completed;
  };

  const resolveConflict = (resolution: "replace" | "skip", allRemaining = false) => {
    if (!uploadTask || !activeConflict) return;

    const nextResolutions = { ...uploadTask.resolutions };

    if (allRemaining) {
      nextResolutions[activeConflict.localPath] = resolution;
      for (const item of conflictQueue) {
        nextResolutions[item.localPath] = resolution;
      }

      const updatedTask = { ...uploadTask, resolutions: nextResolutions };
      setUploadTask(updatedTask);
      setConflictQueue([]);
      setActiveConflict(null);
      void executeResolvedUpload(updatedTask);
    } else {
      nextResolutions[activeConflict.localPath] = resolution;

      const updatedTask = { ...uploadTask, resolutions: nextResolutions };
      setUploadTask(updatedTask);

      const nextQueue = [...conflictQueue];
      nextQueue.shift();

      setConflictQueue(nextQueue);
      if (nextQueue.length > 0) {
        setActiveConflict(nextQueue[0]);
      } else {
        setActiveConflict(null);
        void executeResolvedUpload(updatedTask);
      }
    }
  };

  const uploadPaths = async (paths: string[], targetToken = selectedToken): Promise<Set<string>> => {
    if (!paths.length) return new Set();

    try {
      setError(undefined);

      const conflicts = await backend.checkRemoteConflicts(id, targetToken, paths);

      return await new Promise<Set<string>>((resolve) => {
        const task = { paths, targetToken, resolutions: conflicts.length ? {} : Object.fromEntries(paths.map((path) => [path, "replace" as const])), resolve };
        if (conflicts.length) {
          setUploadTask(task);
          setConflictQueue(conflicts);
          setActiveConflict(conflicts[0]);
        } else {
          void executeResolvedUpload(task);
        }
      });
    } catch (err) {
      setError(String(err));
      return new Set();
    }
  };

  const executeResolvedDownload = async (task: NonNullable<typeof downloadTask>) => {
    const transferItems = task.candidates
      .filter((item) => task.resolutions[item.remoteToken] !== "skip")
      .map((item) => {
        const transferId = crypto.randomUUID();
        return {
          ...item,
          transferId,
          strategy: (task.resolutions[item.remoteToken] ?? "replace") as DownloadConflictStrategy,
          queueItem: {
            id: transferId, fileName: item.fileName, localPath: item.destination, remotePath: item.remoteToken,
            kind: "download" as const, status: "pending" as const, size: item.size, bytesWritten: 0, speed: 0
          }
        };
      });
    if (!transferItems.length) {
      task.resolve(new Set());
      setDownloadTask(null);
      return;
    }
    setTransferQueue((previous) => [...previous, ...transferItems.map((item) => item.queueItem)]);
    const results = await Promise.allSettled(transferItems.map(async (item) => {
      try {
        const finalPath = await backend.downloadFile(id, item.remoteToken, item.destination, item.strategy, item.transferId);
        setTransferQueue((previous) => previous.map((queueItem) => queueItem.id === item.transferId
          ? { ...queueItem, localPath: finalPath, status: "completed" as const }
          : queueItem));
      } catch (error) {
        setTransferQueue((previous) => previous.map((queueItem) => queueItem.id === item.transferId
          ? { ...queueItem, status: "failed" as const, error: String(error) }
          : queueItem));
        throw error;
      }
    }));
    const failed = results.find((result) => result.status === "rejected");
    if (failed?.status === "rejected") setError(`Download failed: ${String(failed.reason)}`);
    if (transferItems.some((item) => item.destination.startsWith(localPath))) await loadLocal(localPath);
    task.resolve(completedKeys(transferItems, results, (item) => item.remoteToken));
    setDownloadTask(null);
  };

  const resolveDownloadConflict = (resolution: DownloadResolution, applyToAll = false) => {
    if (!downloadTask) return;
    const resolutions = resolveDownloadConflictState(downloadTask.candidates, downloadTask.resolutions, resolution, applyToAll);
    const nextTask = { ...downloadTask, resolutions };
    setDownloadTask(nextTask);
    if (!nextTask.candidates.some((item) => item.conflict && !resolutions[item.remoteToken])) {
      void executeResolvedDownload(nextTask);
    }
  };

  const downloadRemoteFiles = async (tokens: string[], destinationDir: string): Promise<Set<string>> => {
    const items = listing?.entries.filter((entry) => tokens.includes(entry.token)) ?? [];
    if (!items.length) return new Set();
    try {
      const candidates = await Promise.all(items.map(async (item) => {
        const destination = destinationDir + (destinationDir.endsWith("/") || destinationDir.endsWith("\\") ? "" : localSeparator) + item.name;
        return { remoteToken: item.token, fileName: item.name, destination, size: item.size, conflict: await backend.localPathExists(destination) };
      }));
      return await new Promise<Set<string>>((resolve) => {
        const task = {
          candidates,
          resolutions: Object.fromEntries(candidates.filter((item) => !item.conflict).map((item) => [item.remoteToken, "replace" as const])),
          resolve
        };
        if (candidates.some((item) => item.conflict)) setDownloadTask(task);
        else void executeResolvedDownload(task);
      });
    } catch (error) {
      setError(`Could not prepare download: ${String(error)}`);
      return new Set();
    }
  };

  const chooseUpload = async () => {
    try {
      setError(undefined);
      const paths = await open({ multiple: true, directory: false, title: "Upload to this folder" });
      if (paths) await uploadPaths(Array.isArray(paths) ? paths : [paths]);
    } catch (err) {
      setError(String(err));
    }
  };

  const uploadLocalSelected = async () => {
    const items = getLocalSelectedEntries();
    if (!items.length) return;
    await uploadPaths(items.map((i) => i.path));
  };

  const downloadSelected = async () => {
    const items = getSelectedEntries();
    if (!items.length) return;

    let destinationDir: string | null = null;
    if (mode === "local") {
      destinationDir = localPath;
    } else {
      const path = await open({ directory: true, multiple: false, title: "Select download directory" });
      if (!path) return;
      destinationDir = Array.isArray(path) ? path[0] : path;
    }

    if (!destinationDir) return;
    await downloadRemoteFiles(items.map((i) => i.token), destinationDir);
  };

  const handleCreateFolder = (isLocal: boolean) => {
    setCreatingNewEntry({ isLocal, kind: "directory" });
  };

  const handleCreateFile = (isLocal: boolean) => {
    setCreatingNewEntry({ isLocal, kind: "file" });
  };

  const handleRenameSelected = (isLocal: boolean) => {
    if (isLocal) {
      const entries = getLocalSelectedEntries();
      if (entries.length !== 1) return;
      setEditingPath(entries[0].path);
    } else {
      const entries = getSelectedEntries();
      if (entries.length !== 1) return;
      setEditingToken(entries[0].token);
    }
  };

  const saveRemotePermissions = async () => {
    if (!permissionEditor) return;
    try {
      await backend.setRemotePermissions(id, permissionEditor.entry.token, permissionEditor.mode);
      setPermissionEditor(null);
      await load(selectedTokenRef.current);
      showToast("Permissions updated", "success");
    } catch (error) {
      setError(`Could not change permissions for ${permissionEditor.entry.name}: ${String(error)}`);
    }
  };

  const handleDeleteSelected = (isLocal: boolean) => {
    const items = isLocal ? getLocalSelectedEntries() : getSelectedEntries();
    if (items.length === 0) return;

    if (confirmBeforeDelete) {
      setDeleteConfirmation({ isLocal, items });
    } else {
      void executeDeletion(isLocal, items);
    }
  };

  const executeDeletion = async (isLocal: boolean, items: Array<LocalEntry | RemoteEntry>) => {
    try {
      if (isLocal) {
        const localItems = items as LocalEntry[];
        for (const item of localItems) {
          await backend.localDeleteEntry(item.path, item.kind === "directory");
        }
        setLocalSelectedPaths(new Set());
        await loadLocal(localPath);
      } else {
        const remoteItems = items as RemoteEntry[];
        for (const item of remoteItems) {
          await backend.deleteEntry(id, item.token, item.kind === "directory");
        }
        setSelectedTokens(new Set());
        await load(selectedTokenRef.current);
      }
    } catch (cause) {
      setError(String(cause));
    }
  };

  const getSelectionText = (isLocal: boolean) => {
    const count = isLocal ? localSelectedPaths.size : selectedTokens.size;
    if (count === 0) return "";
    const entries = isLocal ? getLocalSelectedEntries() : getSelectedEntries();
    const totalSize = entries.reduce((acc, entry) => acc + (entry.kind === "file" ? entry.size : 0), 0);
    const hasFolder = entries.some(e => e.kind === "directory");

    if (count === 1) {
      const entry = entries[0];
      if (!entry) return "";
      return `1 item (${entry.kind === "file" ? formatBytes(entry.size) : "folder"})`;
    }

    const sizeStr = totalSize > 0 ? ` (${formatBytes(totalSize)})` : hasFolder ? " (folders)" : "";
    return `${count} items${sizeStr}`;
  };

  // Multiple selection handlers
  const handleRemoteRowClick = (e: React.MouseEvent, entry: RemoteEntry, index: number) => {
    if (e.metaKey || e.ctrlKey) {
      setSelectedTokens((prev) => {
        const next = new Set(prev);
        if (next.has(entry.token)) {
          next.delete(entry.token);
        } else {
          next.add(entry.token);
        }
        return next;
      });
      setRemoteAnchor(index);
    } else if (e.shiftKey && remoteAnchor !== null) {
      const start = Math.min(remoteAnchor, index);
      const end = Math.max(remoteAnchor, index);
      const next = new Set<string>();
      for (let i = start; i <= end; i++) {
        const r = rows[i];
        if (r && r.type === "entry") {
          next.add(r.entry.token);
        }
      }
      setSelectedTokens(next);
    } else {
      setSelectedTokens(new Set([entry.token]));
      setRemoteAnchor(index);
    }
  };

  const handleLocalRowClick = (e: React.MouseEvent, entry: LocalEntry, index: number) => {
    if (e.metaKey || e.ctrlKey) {
      setLocalSelectedPaths((prev) => {
        const next = new Set(prev);
        if (next.has(entry.path)) {
          next.delete(entry.path);
        } else {
          next.add(entry.path);
        }
        return next;
      });
      setLocalAnchor(index);
    } else if (e.shiftKey && localAnchor !== null) {
      const start = Math.min(localAnchor, index);
      const end = Math.max(localAnchor, index);
      const next = new Set<string>();
      for (let i = start; i <= end; i++) {
        const item = displayedLocalEntries[i];
        if (item) {
          next.add(item.path);
        }
      }
      setLocalSelectedPaths(next);
    } else {
      setLocalSelectedPaths(new Set([entry.path]));
      setLocalAnchor(index);
    }
  };

  // Clipboard cut/copy handlers
  const handleRemoteCopy = () => {
    const entries = getSelectedEntries();
    if (!entries.length) return;
    setClipboard({
      isLocal: false,
      isCut: false,
      entries: entries.map(e => ({ pathOrToken: e.token, name: e.name, isDirectory: e.kind === "directory" }))
    });
  };

  const handleRemoteCut = () => {
    const entries = getSelectedEntries();
    if (!entries.length) return;
    setClipboard({
      isLocal: false,
      isCut: true,
      entries: entries.map(e => ({ pathOrToken: e.token, name: e.name, isDirectory: e.kind === "directory" }))
    });
  };

  const handleLocalCopy = () => {
    const entries = getLocalSelectedEntries();
    if (!entries.length) return;
    setClipboard({
      isLocal: true,
      isCut: false,
      entries: entries.map(e => ({ pathOrToken: e.path, name: e.name, isDirectory: e.kind === "directory" }))
    });
  };

  const handleLocalCut = () => {
    const entries = getLocalSelectedEntries();
    if (!entries.length) return;
    setClipboard({
      isLocal: true,
      isCut: true,
      entries: entries.map(e => ({ pathOrToken: e.path, name: e.name, isDirectory: e.kind === "directory" }))
    });
  };

  const handlePaste = async (isLocalDest: boolean, targetDirTokenOrPath?: string) => {
    if (!clipboard) return;
    const destToken = targetDirTokenOrPath || (isLocalDest ? localPath : selectedToken);

    try {
      if (clipboard.isLocal) {
        if (isLocalDest) {
          // Local to Local Copy/Paste
          for (const item of clipboard.entries) {
            if (clipboard.isCut) {
              await backend.localMoveEntry(item.pathOrToken, destToken);
            } else {
              await backend.localCopyEntry(item.pathOrToken, destToken, item.isDirectory);
            }
          }
        } else {
          // Local to Remote: Upload
          const paths = clipboard.entries.map(e => e.pathOrToken);
          if (paths.length) {
            const completed = await uploadPaths(paths, destToken);
            if (clipboard.isCut) {
              for (const item of clipboard.entries.filter((entry) => completed.has(entry.pathOrToken))) {
                await backend.localDeleteEntry(item.pathOrToken, item.isDirectory);
              }
            }
          }
        }
      } else {
        if (isLocalDest) {
          // Remote to Local: Download
          const tokens = clipboard.entries.map(e => e.pathOrToken);
          if (tokens.length) {
            const completed = await downloadRemoteFiles(tokens, destToken);
            if (clipboard.isCut) {
              for (const item of clipboard.entries.filter((entry) => completed.has(entry.pathOrToken))) {
                await backend.deleteEntry(id, item.pathOrToken, item.isDirectory);
              }
            }
          }
        } else {
          // Remote to Remote Copy/Paste
          for (const item of clipboard.entries) {
            if (clipboard.isCut) {
              await backend.moveRemoteEntry(id, item.pathOrToken, destToken);
            } else {
              await backend.copyRemoteEntry(id, item.pathOrToken, destToken);
            }
          }
        }
      }
    } catch (cause) {
      setError(String(cause));
    } finally {
      if (clipboard.isCut) {
        setClipboard(null);
      }
      if (isLocalDest) {
        await loadLocal(localPath);
      } else {
        await load(selectedTokenRef.current);
      }
    }
  };

  // Context Menu Handlers
  const handleRowContextMenu = (e: React.MouseEvent, entry: LocalEntry | RemoteEntry, isLocal: boolean, index: number) => {
    e.preventDefault();
    e.stopPropagation();

    if (isLocal) {
      const localEntry = entry as LocalEntry;
      if (!localSelectedPaths.has(localEntry.path)) {
        setLocalSelectedPaths(new Set([localEntry.path]));
        setLocalAnchor(index);
      }
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        isLocal: true,
        target: localEntry
      });
    } else {
      const remoteEntry = entry as RemoteEntry;
      if (!selectedTokens.has(remoteEntry.token)) {
        setSelectedTokens(new Set([remoteEntry.token]));
        setRemoteAnchor(index);
      }
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        isLocal: false,
        target: remoteEntry
      });
    }
  };

  const handlePaneContextMenu = (e: React.MouseEvent, isLocal: boolean) => {
    e.preventDefault();
    setContextMenu(isLocal
      ? { x: e.clientX, y: e.clientY, isLocal: true, target: null }
      : { x: e.clientX, y: e.clientY, isLocal: false, target: null });
  };

  const disconnect = async () => {
    await backend.disconnect(id).catch(() => undefined);
    onDisconnect();
  };

  return (
    <main className="workspace">
      <header className={`toolbar ${sidebarCollapsed ? "collapsed-sidebar" : ""}`} data-tauri-drag-region>
        <div data-tauri-drag-region style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span className="status-dot" />
          {(() => {
            const Icon = getProfileIcon(profile.icon);
            return <Icon size={16} style={{ color: profile.color || "var(--text-secondary)" }} />;
          })()}
          <strong data-tauri-drag-region>{profile.name || `${profile.username}@${profile.host}`}</strong>
          {usesInsecureCredentialStorage && (
            <span className="credential-storage-pill" title="Passwords are stored unencrypted in FFTP application data. Switch back to Keychain in Settings.">
              Local passwords
            </span>
          )}
        </div>
        <nav aria-label="Workspace mode">
          <Button className={mode === "terminal" ? "active" : ""} onPress={() => setMode("terminal")}>Terminal</Button>
          <Button className={mode === "file" ? "active" : ""} onPress={() => setMode("file")}>File</Button>
          <Button className={mode === "split" ? "active" : ""} onPress={() => setMode("split")}>Split</Button>
          <Button className={mode === "local" ? "active" : ""} onPress={() => setMode("local")}>Local</Button>
        </nav>
        <div className="window-actions"><Button aria-label="Disconnect" onPress={() => void disconnect()}><Unplug size={16} /></Button></div>
      </header>
      <section ref={splitContainerRef} className={`split mode-${mode}`} style={{ "--left-width": `${splitWidth}%` } as React.CSSProperties}>

        {/* LEFT COLUMN: Terminal Pane */}
        <div className="terminal-pane"><div className="terminal-title"><TerminalSquare size={14} /> Terminal</div><Terminal connectionId={id} /></div>

        <LocalFilesPanel
          path={localPath}
          separator={localSeparator}
          entries={displayedLocalEntries}
          loading={localLoading}
          dragging={draggingLocal}
          selectedPaths={localSelectedPaths}
          dragOverFolder={dragOverFolder}
          dragHoverParent={dragHoverActive === "local-parent"}
          clipboard={clipboard}
          creatingNewEntry={creatingNewEntry}
          editingPath={editingPath}
          showSearch={showLocalSearch}
          searchQuery={localSearchQuery}
          searchInputRef={localSearchInputRef}
          pointerDragMovedRef={localPointerDragMovedRef}
          selectionText={getSelectionText(true)}
          selectedEntries={getLocalSelectedEntries()}
          onLoad={loadLocal}
          onError={(message) => setError(message)}
          onCreateFile={() => handleCreateFile(true)}
          onCreateFolder={() => handleCreateFolder(true)}
          onRenameSelected={() => handleRenameSelected(true)}
          onDeleteSelected={() => handleDeleteSelected(true)}
          showUpload={mode !== "local"}
          onUploadSelected={() => { void uploadLocalSelected(); }}
          onSearchQueryChange={setLocalSearchQuery}
          onSearchClose={() => { setLocalSearchQuery(""); setShowLocalSearch(false); }}
          onActivate={() => setActivePane("local")}
          onCreatingNewEntryChange={setCreatingNewEntry}
          onEditingPathChange={setEditingPath}
          onRowClick={handleLocalRowClick}
          onRowContextMenu={(event, entry, index) => handleRowContextMenu(event, entry, true, index)}
          onPointerDown={beginLocalPointerDrag}
          onPaneContextMenu={(event) => handlePaneContextMenu(event, true)}
        />

        {/* DRAGGABLE DIVIDER */}
        {(mode === "split" || mode === "local") && (
          <div
            className={`split-resizer ${resizing ? "dragging" : ""}`}
            onMouseDown={handleResizeStart}
          />
        )}

        <RemoteFilesPanel
          connectionId={id}
          listing={listing}
          loading={loading}
          selectedToken={selectedToken}
          rows={rows}
          headers={table.getHeaderGroups()[0].headers.map((header) => ({
            id: header.id,
            label: String(header.column.columnDef.header),
            sorted: header.column.getIsSorted(),
            toggle: () => header.column.toggleSorting(),
          }))}
          virtualItems={rowVirtualizer.getVirtualItems()}
          virtualHeight={rowVirtualizer.getTotalSize()}
          setScrollElement={setScrollElement}
          dragging={draggingRemote}
          selectedTokens={selectedTokens}
          dragOverFolder={dragOverFolder}
          dragHoverParent={dragHoverActive === "remote-parent"}
          clipboard={clipboard}
          creatingNewEntry={creatingNewEntry}
          editingToken={editingToken}
          showSearch={showRemoteSearch}
          searchQuery={remoteSearchQuery}
          searchInputRef={remoteSearchInputRef}
          pointerDragMovedRef={remotePointerDragMovedRef}
          selectionText={getSelectionText(false)}
          transferQueue={transferQueue}
          showQueueDetails={showQueueDetails}
          paused={isPaused}
          onLoadToken={load}
          onLoadPath={loadPath}
          onReload={() => load(selectedTokenRef.current)}
          onError={(message) => setError(message)}
          onCreateFile={() => handleCreateFile(false)}
          onCreateFolder={() => handleCreateFolder(false)}
          onRenameSelected={() => handleRenameSelected(false)}
          onDeleteSelected={() => handleDeleteSelected(false)}
          onChooseUpload={() => { void chooseUpload(); }}
          onDownloadSelected={() => { void downloadSelected(); }}
          onSearchQueryChange={setRemoteSearchQuery}
          onSearchClose={() => { setRemoteSearchQuery(""); setShowRemoteSearch(false); }}
          onActivate={() => setActivePane("remote")}
          onCreatingNewEntryChange={setCreatingNewEntry}
          onEditingTokenChange={setEditingToken}
          onRowClick={handleRemoteRowClick}
          onRowContextMenu={(event, entry, index) => handleRowContextMenu(event, entry, false, index)}
          onPointerDown={beginRemotePointerDrag}
          onPaneContextMenu={(event) => handlePaneContextMenu(event, false)}
          onQueueDetailsChange={setShowQueueDetails}
          onTogglePause={() => { void handleTogglePause(); }}
          onCancelAll={() => { void handleCancelAllTransfers(); }}
          onCancelTransfer={(transferId) => { void handleCancelTransfer(transferId); }}
          onClearQueue={() => setTransferQueue([])}
        />

      </section>

      {/* Context Menu Overlay */}
      {contextMenu && (
        <div
          className="context-menu"
          style={{
            position: "fixed",
            top: contextMenu.y,
            left: contextMenu.x,
            zIndex: 1000
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.isLocal ? (
            <>
              {contextMenu.target ? (
                <>
                  {contextMenu.target.kind === "directory" && (
                    <button className="context-menu-item" onClick={() => { void loadLocal(contextMenu.target!.path); setContextMenu(null); }}>
                      <Folder size={13} /> Open
                    </button>
                  )}
                  <button className="context-menu-item" onClick={() => { handleLocalCopy(); setContextMenu(null); }}>
                    <Copy size={13} /> Copy
                  </button>
                  <button className="context-menu-item" onClick={() => { handleLocalCut(); setContextMenu(null); }}>
                    <Scissors size={13} /> Cut
                  </button>
                  {contextMenu.target.kind === "directory" && (
                    <button className="context-menu-item" onClick={() => { void handlePaste(true, contextMenu.target!.path); setContextMenu(null); }} disabled={!clipboard}>
                      <Clipboard size={13} /> Paste Into
                    </button>
                  )}
                  {contextMenu.target.kind === "file" && (
                    <button className="context-menu-item" onClick={() => { void uploadLocalSelected(); setContextMenu(null); }}>
                      <Upload size={13} /> Upload
                    </button>
                  )}
                  <hr className="context-menu-divider" />
                  <button className="context-menu-item" onClick={() => { void handleRenameSelected(true); setContextMenu(null); }}>
                    <Pencil size={13} /> Rename
                  </button>
                  <button className="context-menu-item context-menu-danger" onClick={() => { void handleDeleteSelected(true); setContextMenu(null); }}>
                    <Trash2 size={13} /> Delete
                  </button>
                </>
              ) : (
                <>
                  <button className="context-menu-item" onClick={() => { void handleCreateFile(true); setContextMenu(null); }}>
                    <FilePlus size={13} /> New File
                  </button>
                  <button className="context-menu-item" onClick={() => { void handleCreateFolder(true); setContextMenu(null); }}>
                    <FolderPlus size={13} /> New Folder
                  </button>
                  <button className="context-menu-item" onClick={() => { void handlePaste(true); setContextMenu(null); }} disabled={!clipboard}>
                    <Clipboard size={13} /> Paste
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              {contextMenu.target ? (
                <>
                  {contextMenu.target.kind === "directory" && (
                    <button className="context-menu-item" onClick={() => { void load(contextMenu.target!.token); setContextMenu(null); }}>
                      <Folder size={13} /> Open
                    </button>
                  )}
                  <button className="context-menu-item" onClick={() => { handleRemoteCopy(); setContextMenu(null); }}>
                    <Copy size={13} /> Copy
                  </button>
                  <button className="context-menu-item" onClick={() => { handleRemoteCut(); setContextMenu(null); }}>
                    <Scissors size={13} /> Cut
                  </button>
                  {contextMenu.target.kind === "directory" && (
                    <button className="context-menu-item" onClick={() => { void handlePaste(false, contextMenu.target!.token); setContextMenu(null); }} disabled={!clipboard}>
                      <Clipboard size={13} /> Paste Into
                    </button>
                  )}
                  {(contextMenu.target.kind === "file" || contextMenu.target.kind === "directory") && (
                    <button className="context-menu-item" onClick={() => { void downloadSelected(); setContextMenu(null); }}>
                      <Download size={13} /> Download
                    </button>
                  )}
                  {(contextMenu.target.kind === "file" || contextMenu.target.kind === "directory") && (
                    <button className="context-menu-item" onClick={() => {
                      const entry = contextMenu.target!;
                      setPermissionEditor({ entry, mode: (entry.permissions ?? 0o644) & 0o777 });
                      setContextMenu(null);
                    }}>
                      <ShieldCheck size={13} /> Change permissions
                    </button>
                  )}
                  <hr className="context-menu-divider" />
                  <button className="context-menu-item" onClick={() => { void handleRenameSelected(false); setContextMenu(null); }}>
                    <Pencil size={13} /> Rename
                  </button>
                  <button className="context-menu-item context-menu-danger" onClick={() => { void handleDeleteSelected(false); setContextMenu(null); }}>
                    <Trash2 size={13} /> Delete
                  </button>
                </>
              ) : (
                <>
                  <button className="context-menu-item" onClick={() => { void handleCreateFile(false); setContextMenu(null); }}>
                    <FilePlus size={13} /> New File
                  </button>
                  <button className="context-menu-item" onClick={() => { void handleCreateFolder(false); setContextMenu(null); }}>
                    <FolderPlus size={13} /> New Folder
                  </button>
                  <button className="context-menu-item" onClick={() => { void handlePaste(false); setContextMenu(null); }} disabled={!clipboard}>
                    <Clipboard size={13} /> Paste
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}

      <RemoteOperationDialogs
        uploadConflict={activeConflict}
        downloadConflict={downloadTask?.candidates.find((item) => item.conflict && !downloadTask.resolutions[item.remoteToken])}
        permissionEditor={permissionEditor}
        onCancelUpload={() => {
          uploadTask?.resolve(new Set());
          setActiveConflict(null);
          setUploadTask(null);
          setConflictQueue([]);
        }}
        onResolveUpload={resolveConflict}
        onCancelDownload={() => { downloadTask?.resolve(new Set()); setDownloadTask(null); }}
        onResolveDownload={resolveDownloadConflict}
        onPermissionEditorChange={setPermissionEditor}
        onSavePermissions={() => { void saveRemotePermissions(); }}
      />

      {/* Delete Confirmation Custom Modal */}
      {deleteConfirmation && (
        <div className="modal-overlay" onClick={() => setDeleteConfirmation(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ width: "320px", padding: "18px", gap: "12px", alignItems: "center" }}>
            <div style={{
              width: "32px",
              height: "32px",
              borderRadius: "50%",
              backgroundColor: "rgba(239, 68, 68, 0.12)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#ef4444",
              marginBottom: "4px"
            }}>
              <Trash2 size={16} />
            </div>

            <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--text-primary)", textAlign: "center" }}>
              Permanently delete {deleteConfirmation.items.length === 1 ? "item" : `${deleteConfirmation.items.length} items`}?
            </div>

            {deleteConfirmation.items.length === 1 && (
              <div style={{ fontSize: "12px", color: "var(--text-secondary)", textAlign: "center", wordBreak: "break-all", marginTop: "-4px" }}>
                "{deleteConfirmation.items[0].name}"
              </div>
            )}

            <div style={{ display: "flex", gap: "8px", width: "100%", marginTop: "6px" }}>
              <Button
                onPress={() => setDeleteConfirmation(null)}
                style={{
                  flex: 1,
                  background: "rgba(255, 255, 255, 0.05)",
                  color: "var(--text-secondary)",
                  border: 0,
                  borderRadius: "6px",
                  fontSize: "12px",
                  fontWeight: 600,
                  height: "32px",
                  cursor: "pointer"
                }}
              >
                Cancel
              </Button>
              <Button
                onPress={() => {
                  void executeDeletion(deleteConfirmation.isLocal, deleteConfirmation.items);
                  setDeleteConfirmation(null);
                }}
                style={{
                  flex: 1,
                  background: "#ef4444",
                  color: "#fff",
                  border: 0,
                  borderRadius: "6px",
                  fontSize: "12px",
                  fontWeight: 600,
                  height: "32px",
                  cursor: "pointer"
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        </div>
      )}
      {localPointerDrag && (
        <div className="drag-preview-ghost" style={{ position: "fixed", left: localPointerDrag.x + 14, top: localPointerDrag.y + 14, zIndex: 2000, pointerEvents: "none" }}>
          Moving {localPointerDrag.paths.length} {localPointerDrag.paths.length === 1 ? "item" : "items"}
        </div>
      )}
      {remotePointerDrag && (
        <div className="drag-preview-ghost" style={{ position: "fixed", left: remotePointerDrag.x + 14, top: remotePointerDrag.y + 14, zIndex: 2000, pointerEvents: "none" }}>
          Moving {remotePointerDrag.tokens.length} {remotePointerDrag.tokens.length === 1 ? "item" : "items"}
        </div>
      )}
    </main>
  );
}
