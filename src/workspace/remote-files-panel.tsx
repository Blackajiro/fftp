import { Button } from "react-aria-components";
import { ArrowDown, ArrowUp, CheckCircle2, ChevronDown, ChevronUp, Download, File, FilePlus, Folder, FolderPlus, Loader2, Pause, Pencil, Play, RefreshCw, Search, Trash2, Upload, X } from "lucide-react";
import { backend } from "../api";
import { formatBytes, formatPermissions } from "../file-manager-utils";
import type { DirectoryListing, RemoteEntry, TransferQueueItem } from "../types";

export type RemotePanelRow = { type: "parent"; token: string } | { type: "new-entry"; kind: "file" | "directory" } | { type: "entry"; entry: RemoteEntry };
type ClipboardContent = { isLocal: boolean; isCut: boolean; entries: Array<{ pathOrToken: string }> } | null;
type NewEntry = { isLocal: boolean; kind: "file" | "directory" } | null;

interface RemoteFilesPanelProps {
  connectionId: string; listing?: DirectoryListing; loading: boolean; selectedToken: string;
  rows: RemotePanelRow[]; headers: Array<{ id: string; label: string; sorted: false | "asc" | "desc"; toggle: () => void }>;
  virtualItems: Array<{ index: number; start: number }>; virtualHeight: number; setScrollElement: (element: HTMLDivElement | null) => void;
  dragging: boolean; selectedTokens: Set<string>; dragOverFolder: string | null; dragHoverParent: boolean;
  clipboard: ClipboardContent; creatingNewEntry: NewEntry; editingToken: string | null;
  showSearch: boolean; searchQuery: string; searchInputRef: React.RefObject<HTMLInputElement | null>;
  pointerDragMovedRef: React.RefObject<boolean>; selectionText: string; transferQueue: TransferQueueItem[];
  showQueueDetails: boolean; paused: boolean;
  onLoadToken: (token: string) => Promise<void>; onLoadPath: (path: string) => Promise<void>; onReload: () => Promise<void>;
  onError: (message: string) => void; onCreateFile: () => void; onCreateFolder: () => void;
  onRenameSelected: () => void; onDeleteSelected: () => void; onChooseUpload: () => void; onDownloadSelected: () => void;
  onSearchQueryChange: (value: string) => void; onSearchClose: () => void; onActivate: () => void;
  onCreatingNewEntryChange: (value: NewEntry) => void; onEditingTokenChange: (value: string | null) => void;
  onRowClick: (event: React.MouseEvent, entry: RemoteEntry, index: number) => void;
  onRowContextMenu: (event: React.MouseEvent, entry: RemoteEntry, index: number) => void;
  onPointerDown: (event: React.PointerEvent, entry: RemoteEntry) => void; onPaneContextMenu: (event: React.MouseEvent) => void;
  onQueueDetailsChange: (value: boolean) => void; onTogglePause: () => void; onCancelAll: () => void;
  onCancelTransfer: (id: string) => void; onClearQueue: () => void;
}

export function RemoteFilesPanel(props: RemoteFilesPanelProps) {
  const finishNewEntry = async (event: React.KeyboardEvent<HTMLInputElement>, kind: "file" | "directory") => {
    if (event.key === "Escape") return props.onCreatingNewEntryChange(null);
    if (event.key !== "Enter") return;
    const name = event.currentTarget.value.trim();
    try {
      if (name) {
        if (kind === "directory") await backend.createDirectory(props.connectionId, props.selectedToken, name);
        else await backend.createFile(props.connectionId, props.selectedToken, name);
        await props.onReload();
      }
    } catch (error) { props.onError(String(error)); }
    props.onCreatingNewEntryChange(null);
  };

  const finishRename = async (event: React.KeyboardEvent<HTMLInputElement>, entry: RemoteEntry) => {
    if (event.key === "Escape") return props.onEditingTokenChange(null);
    if (event.key !== "Enter") return;
    const name = event.currentTarget.value.trim();
    try { if (name && name !== entry.name) { await backend.renameEntry(props.connectionId, entry.token, name); await props.onReload(); } }
    catch (error) { props.onError(String(error)); }
    props.onEditingTokenChange(null);
  };

  const activeTransfers = props.transferQueue.filter((item) => item.status === "transferring" || item.status === "pending" || item.status === "paused");
  return <div className={`files-pane ${props.dragging ? "dragging" : ""}`} onContextMenu={props.onPaneContextMenu}>
    <div className="pathbar">
      {props.listing ? <div className="breadcrumbs"><Button onPress={() => void props.onLoadPath("/")} className="breadcrumb-item">Root</Button>{props.listing.displayPath.split("/").filter(Boolean).map((segment, index, parts) => { const target = "/" + parts.slice(0, index + 1).join("/"); return <span key={target} style={{ display: "inline-flex", alignItems: "center" }}><span className="breadcrumb-separator">/</span><Button onPress={() => void props.onLoadPath(target)} className={`breadcrumb-item ${index === parts.length - 1 ? "active" : ""}`} isDisabled={index === parts.length - 1}>{segment}</Button></span>; })}</div> : <span>Loading…</span>}
      <Button aria-label="Refresh" onPress={() => void props.onReload()} isDisabled={props.loading}>{props.loading ? <Loader2 className="animate-spin" size={15} /> : <RefreshCw size={15} />}</Button>
    </div>
    <div className="file-actions">
      <Button onPress={props.onCreateFile}><FilePlus size={14} /> New file</Button><Button onPress={props.onCreateFolder}><FolderPlus size={14} /> New folder</Button>
      <Button aria-label="Rename" onPress={props.onRenameSelected} isDisabled={props.selectedTokens.size !== 1}><Pencil size={14} /></Button><Button aria-label="Delete" onPress={props.onDeleteSelected} isDisabled={props.selectedTokens.size === 0}><Trash2 size={14} /></Button>
      {props.selectedTokens.size > 0 && <span className="selection-info" style={{ marginLeft: "8px", fontSize: "12px", color: "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{props.selectionText}</span>}
      <span style={{ flex: 1 }} /><Button onPress={props.onChooseUpload}><Upload size={14} /> Upload</Button><Button onPress={props.onDownloadSelected} isDisabled={props.selectedTokens.size === 0}><Download size={14} /> Download</Button>
    </div>
    {props.showSearch && <div className="search-bar-container" style={{ display: "flex", alignItems: "center", padding: "6px 12px", background: "rgba(255, 255, 255, 0.02)", borderBottom: "1px solid var(--border-color)", gap: "8px" }}>
      <Search size={14} style={{ color: "var(--text-secondary)" }} /><input ref={props.searchInputRef} type="text" value={props.searchQuery} onChange={(event) => props.onSearchQueryChange(event.target.value)} placeholder="Search remote files..." style={{ flex: 1, background: "rgba(0, 0, 0, 0.2)", border: "1px solid var(--border-color)", borderRadius: "4px", padding: "4px 8px", fontSize: "12px", color: "var(--text-primary)", outline: "none" }} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); props.onSearchClose(); } }} />
      <Button onPress={props.onSearchClose} style={{ background: "transparent", border: 0, color: "var(--text-secondary)", cursor: "pointer", fontSize: "11px", padding: "4px" }}>Close</Button>
    </div>}
    <div className="file-header">{props.headers.map((header) => <button key={header.id} onClick={header.toggle}>{header.label}{header.sorted === "asc" && <ArrowUp size={12} style={{ marginLeft: "4px" }} />}{header.sorted === "desc" && <ArrowDown size={12} style={{ marginLeft: "4px" }} />}</button>)}</div>
    <div className="file-list" ref={props.setScrollElement} onMouseDownCapture={props.onActivate}>
      {props.listing && props.listing.entries.length === 0 ? <div className="empty-state"><Folder size={48} className="empty-state-icon folder-icon" /><h3>Empty Folder</h3><p>This directory has no files. Drag and drop files here to upload them.</p></div> : <div className="virtual-files" style={{ height: props.virtualHeight }}>
        {props.virtualItems.map((item) => {
          const row = props.rows[item.index];
          if (row.type === "parent") return <button key="parent" data-parent-token={row.token} className={`file-row virtual-row ${props.dragHoverParent ? "drag-hover-parent" : ""}`} style={{ transform: `translateY(${item.start}px)` }} onDoubleClick={() => void props.onLoadToken(row.token)}><span><Folder size={17} className="folder-icon" /> ..</span><span>—</span><span>—</span><span>—</span></button>;
          if (row.type === "new-entry") return <div key="new-entry" className="file-row virtual-row editing-row" style={{ transform: `translateY(${item.start}px)` }}><span>{row.kind === "directory" ? <Folder size={17} className="folder-icon" /> : <File size={17} className="file-icon" />}<input type="text" className="inline-edit-input" defaultValue={row.kind === "directory" ? "New Folder" : "new_file.txt"} autoFocus onFocus={(event) => event.currentTarget.select()} onKeyDown={(event) => void finishNewEntry(event, row.kind)} onBlur={() => props.onCreatingNewEntryChange(null)} /></span><span>—</span><span>—</span><span>—</span></div>;
          const entry = row.entry;
          const cut = props.clipboard && !props.clipboard.isLocal && props.clipboard.isCut && props.clipboard.entries.some((clipboardEntry) => clipboardEntry.pathOrToken === entry.token);
          const editing = props.editingToken === entry.token;
          return <button key={entry.token} data-token={entry.token} data-kind={entry.kind} className={`file-row virtual-row ${props.selectedTokens.has(entry.token) ? "selected" : ""} ${props.dragOverFolder === entry.token ? "drag-over-folder" : ""} ${cut ? "cut-item" : ""}`} style={{ transform: `translateY(${item.start}px)` }} onClick={(event) => !editing && !props.pointerDragMovedRef.current && props.onRowClick(event, entry, item.index)} onContextMenu={(event) => !editing && props.onRowContextMenu(event, entry, item.index)} onDoubleClick={() => !editing && entry.kind === "directory" && void props.onLoadToken(entry.token)} draggable={false} onPointerDown={(event) => props.onPointerDown(event, entry)}>
            <span>{entry.kind === "directory" ? <Folder size={17} className="folder-icon" /> : <File size={17} className="file-icon" />}{editing ? <input type="text" className="inline-edit-input" defaultValue={entry.name} autoFocus onFocus={(event) => event.currentTarget.select()} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => void finishRename(event, entry)} onBlur={() => props.onEditingTokenChange(null)} /> : entry.name}</span>
            <span>{entry.kind === "file" ? formatBytes(entry.size) : "—"}</span><span>{entry.modified ? new Date(entry.modified * 1000).toLocaleDateString() : "—"}</span><span className="permission-badge" title={entry.permissions === undefined ? "Permission information unavailable" : `Mode ${entry.permissions.toString(8)}`}>{formatPermissions(entry.permissions)}</span>
          </button>;
        })}
      </div>}
    </div>
    {props.dragging && <div className="drop-overlay"><Upload size={28} /> Drop to upload</div>}
    {props.transferQueue.length > 0 && <div className={`transfer-widget ${props.showQueueDetails ? "" : "collapsed"}`}>
      <div className="transfer-widget-header" onClick={() => props.onQueueDetailsChange(!props.showQueueDetails)}><div className="transfer-widget-header-title">{activeTransfers.length ? <Loader2 className="animate-spin" size={14} /> : <CheckCircle2 size={14} style={{ color: "var(--accent-color)" }} />}<span>Transfers ({activeTransfers.length} active, {props.transferQueue.filter((item) => item.status === "completed").length} done)</span></div>
        <div className="transfer-widget-header-actions">{activeTransfers.length ? <><button className="transfer-widget-btn" onClick={(event) => { event.stopPropagation(); props.onTogglePause(); }} title={props.paused ? "Resume All" : "Pause All"}>{props.paused ? <Play size={13} /> : <Pause size={13} />}</button><button className="transfer-widget-btn" onClick={(event) => { event.stopPropagation(); props.onCancelAll(); }} title="Cancel All"><Trash2 size={13} /></button></> : <button className="transfer-widget-btn" onClick={(event) => { event.stopPropagation(); props.onClearQueue(); }} title="Clear History"><X size={13} /></button>}<button className="transfer-widget-btn">{props.showQueueDetails ? <ChevronDown size={14} /> : <ChevronUp size={14} />}</button></div>
      </div>
      {props.showQueueDetails && <div className="transfer-widget-content">{props.transferQueue.map((item) => { const percent = item.size > 0 ? Math.min(100, Math.round((item.bytesWritten / item.size) * 100)) : 0; const active = item.status === "transferring" || item.status === "pending" || item.status === "paused"; return <div key={item.id} className="transfer-queue-item"><div className="transfer-queue-item-info"><span className="transfer-queue-item-name" title={item.fileName}>{item.kind === "upload" ? "↑" : "↓"} {item.fileName}</span><div style={{ display: "flex", alignItems: "center", gap: "8px" }}><span className="transfer-queue-item-meta">{item.status === "pending" && "Pending"}{item.status === "paused" && "Paused"}{item.status === "completed" && "Completed"}{item.status === "failed" && "Failed"}{item.status === "transferring" && `${percent}% (${formatBytes(item.bytesWritten)} / ${formatBytes(item.size)})`}</span>{active && <button className="transfer-widget-btn" style={{ padding: "2px" }} onClick={(event) => { event.stopPropagation(); props.onCancelTransfer(item.id); }} title="Cancel Transfer"><X size={12} /></button>}</div></div>{item.status === "transferring" && <><div className="transfer-queue-item-progress-bg"><div className="transfer-queue-item-progress-bar" style={{ width: `${percent}%` }} /></div><div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", color: "var(--text-secondary)" }}><span>{formatBytes(item.speed)}/s</span></div></>}{item.status === "failed" && item.error && <div className="transfer-queue-item-error">{item.error}</div>}</div>; })}</div>}
    </div>}
  </div>;
}
