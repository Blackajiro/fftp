import { Button } from "react-aria-components";
import { File, FilePlus, Folder, FolderPlus, Loader2, Pencil, RefreshCw, Search, Trash2, Upload } from "lucide-react";
import { backend } from "../api";
import { formatBytes } from "../file-manager-utils";
import type { LocalEntry } from "../types";

type ClipboardContent = { isLocal: boolean; isCut: boolean; entries: Array<{ pathOrToken: string }> } | null;
type NewEntry = { isLocal: boolean; kind: "file" | "directory" } | null;

interface LocalFilesPanelProps {
  path: string; separator: string; entries: LocalEntry[]; loading: boolean; dragging: boolean;
  selectedPaths: Set<string>; dragOverFolder: string | null; dragHoverParent: boolean;
  clipboard: ClipboardContent; creatingNewEntry: NewEntry; editingPath: string | null;
  showSearch: boolean; searchQuery: string; searchInputRef: React.RefObject<HTMLInputElement | null>;
  pointerDragMovedRef: React.RefObject<boolean>; selectionText: string; selectedEntries: LocalEntry[];
  onLoad: (path: string) => Promise<void>; onError: (message: string) => void;
  onCreateFile: () => void; onCreateFolder: () => void; onRenameSelected: () => void;
  onDeleteSelected: () => void; showUpload: boolean; onUploadSelected: () => void; onSearchQueryChange: (value: string) => void;
  onSearchClose: () => void; onActivate: () => void; onCreatingNewEntryChange: (value: NewEntry) => void;
  onEditingPathChange: (value: string | null) => void;
  onRowClick: (event: React.MouseEvent, entry: LocalEntry, index: number) => void;
  onRowContextMenu: (event: React.MouseEvent, entry: LocalEntry, index: number) => void;
  onPointerDown: (event: React.PointerEvent, entry: LocalEntry) => void;
  onPaneContextMenu: (event: React.MouseEvent) => void;
}

export function LocalFilesPanel(props: LocalFilesPanelProps) {
  const finishNewEntry = async (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") return props.onCreatingNewEntryChange(null);
    if (event.key !== "Enter" || !props.creatingNewEntry) return;
    const name = event.currentTarget.value.trim();
    try {
      if (name) {
        if (props.creatingNewEntry.kind === "directory") await backend.localCreateDirectory(props.path, name);
        else await backend.localCreateFile(props.path, name);
        await props.onLoad(props.path);
      }
    } catch (error) { props.onError(String(error)); }
    props.onCreatingNewEntryChange(null);
  };

  const finishRename = async (event: React.KeyboardEvent<HTMLInputElement>, entry: LocalEntry) => {
    if (event.key === "Escape") return props.onEditingPathChange(null);
    if (event.key !== "Enter") return;
    const name = event.currentTarget.value.trim();
    try { if (name && name !== entry.name) { await backend.localRenameEntry(entry.path, name); await props.onLoad(props.path); } }
    catch (error) { props.onError(String(error)); }
    props.onEditingPathChange(null);
  };

  return <div className={`local-pane ${props.dragging ? "dragging" : ""}`} onContextMenu={props.onPaneContextMenu}>
    <div className="pathbar"><div className="breadcrumbs">
      <Button onPress={() => void props.onLoad("/")} className="breadcrumb-item">Local</Button>
      {props.path.split(props.separator).filter(Boolean).map((segment, index, parts) => {
        const target = (props.path.startsWith("/") ? "/" : "") + parts.slice(0, index + 1).join(props.separator);
        return <span key={target} style={{ display: "inline-flex", alignItems: "center" }}><span className="breadcrumb-separator">/</span><Button onPress={() => void props.onLoad(target)} className={`breadcrumb-item ${index === parts.length - 1 ? "active" : ""}`} isDisabled={index === parts.length - 1}>{segment}</Button></span>;
      })}
    </div><Button aria-label="Refresh Local" onPress={() => void props.onLoad(props.path)} isDisabled={props.loading}>{props.loading ? <Loader2 className="animate-spin" size={15} /> : <RefreshCw size={15} />}</Button></div>
    <div className="file-actions">
      <Button onPress={props.onCreateFile}><FilePlus size={14} /> New file</Button><Button onPress={props.onCreateFolder}><FolderPlus size={14} /> New folder</Button>
      <Button aria-label="Rename Local" onPress={props.onRenameSelected} isDisabled={props.selectedPaths.size !== 1}><Pencil size={14} /></Button><Button aria-label="Delete Local" onPress={props.onDeleteSelected} isDisabled={props.selectedPaths.size === 0}><Trash2 size={14} /></Button>
      {props.selectedPaths.size > 0 && <span className="selection-info" style={{ marginLeft: "8px", fontSize: "12px", color: "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{props.selectionText}</span>}
      <span style={{ flex: 1 }} />{props.showUpload && <Button onPress={props.onUploadSelected} isDisabled={props.selectedEntries.length === 0}><Upload size={14} /> Upload</Button>}
    </div>
    {props.showSearch && <div className="search-bar-container" style={{ display: "flex", alignItems: "center", padding: "6px 12px", background: "rgba(255, 255, 255, 0.02)", borderBottom: "1px solid var(--border-color)", gap: "8px" }}>
      <Search size={14} style={{ color: "var(--text-secondary)" }} /><input ref={props.searchInputRef} type="text" value={props.searchQuery} onChange={(event) => props.onSearchQueryChange(event.target.value)} placeholder="Search local files..." style={{ flex: 1, background: "rgba(0, 0, 0, 0.2)", border: "1px solid var(--border-color)", borderRadius: "4px", padding: "4px 8px", fontSize: "12px", color: "var(--text-primary)", outline: "none" }} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); props.onSearchClose(); } }} />
      <Button onPress={props.onSearchClose} style={{ background: "transparent", border: 0, color: "var(--text-secondary)", cursor: "pointer", fontSize: "11px", padding: "4px" }}>Close</Button>
    </div>}
    <div className="file-header"><button style={{ pointerEvents: "none" }}>Name</button><button style={{ pointerEvents: "none" }}>Size</button><button style={{ pointerEvents: "none" }}>Modified</button></div>
    <div className="file-list" style={{ overflowY: "auto", flex: 1 }} onMouseDownCapture={props.onActivate}>
      {props.entries.length === 0 ? <div className="empty-state"><Folder size={48} className="empty-state-icon folder-icon" /><h3>Empty Folder</h3><p>This directory has no files.</p></div> : <div className="file-list-rows" style={{ display: "flex", flexDirection: "column" }}>
        {props.path !== "/" && props.path !== "" && <button className={`file-row ${props.dragHoverParent ? "drag-hover-parent" : ""}`} onDoubleClick={() => void props.onLoad(props.path.split(props.separator).slice(0, -1).join(props.separator) || (props.path.startsWith("/") ? "/" : ""))}><span><Folder size={17} className="folder-icon" /> ..</span><span>—</span><span>—</span></button>}
        {props.creatingNewEntry?.isLocal && <div className="file-row editing-row"><span>{props.creatingNewEntry.kind === "directory" ? <Folder size={17} className="folder-icon" /> : <File size={17} className="file-icon" />}<input type="text" className="inline-edit-input" defaultValue={props.creatingNewEntry.kind === "directory" ? "New Folder" : "new_file.txt"} autoFocus onFocus={(event) => event.currentTarget.select()} onKeyDown={finishNewEntry} onBlur={() => props.onCreatingNewEntryChange(null)} /></span><span>—</span><span>—</span></div>}
        {props.entries.map((entry, index) => {
          const cut = props.clipboard?.isLocal && props.clipboard.isCut && props.clipboard.entries.some((item) => item.pathOrToken === entry.path);
          const editing = props.editingPath === entry.path;
          return <button key={entry.path} data-path={entry.path} data-kind={entry.kind} className={`file-row ${props.selectedPaths.has(entry.path) ? "selected" : ""} ${props.dragOverFolder === entry.path ? "drag-over-folder" : ""} ${cut ? "cut-item" : ""}`} title="Drag inside FFTP to move. Hold Option while dragging to export to Finder." onClick={(event) => !editing && !props.pointerDragMovedRef.current && props.onRowClick(event, entry, index)} onContextMenu={(event) => !editing && props.onRowContextMenu(event, entry, index)} onDoubleClick={() => !editing && entry.kind === "directory" ? void props.onLoad(entry.path) : undefined} draggable={false} onPointerDown={(event) => props.onPointerDown(event, entry)}>
            <span>{entry.kind === "directory" ? <Folder size={17} className="folder-icon" /> : <File size={17} className="file-icon" />}{editing ? <input type="text" className="inline-edit-input" defaultValue={entry.name} autoFocus onFocus={(event) => event.currentTarget.select()} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => void finishRename(event, entry)} onBlur={() => props.onEditingPathChange(null)} /> : entry.name}</span>
            <span>{entry.kind === "file" ? formatBytes(entry.size) : "—"}</span><span>{entry.modified ? new Date(entry.modified * 1000).toLocaleDateString() : "—"}</span>
          </button>;
        })}
      </div>}
      {props.dragging && <div className="drop-overlay"><Upload size={28} /> Drop to copy here</div>}
    </div>
  </div>;
}
