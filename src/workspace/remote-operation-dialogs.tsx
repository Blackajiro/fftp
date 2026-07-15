import { Fragment } from "react";
import { Button } from "react-aria-components";
import { formatPermissions } from "../file-manager-utils";
import type { ConflictItem, DownloadConflictStrategy, RemoteEntry } from "../types";

type DownloadResolution = DownloadConflictStrategy | "skip";
type DownloadConflict = { remoteToken: string; fileName: string; destination: string; conflict: boolean };
type PermissionEditor = { entry: RemoteEntry; mode: number };

interface RemoteOperationDialogsProps {
  uploadConflict: ConflictItem | null;
  downloadConflict?: DownloadConflict;
  permissionEditor: PermissionEditor | null;
  onCancelUpload: () => void;
  onResolveUpload: (resolution: "replace" | "skip", applyToAll?: boolean) => void;
  onCancelDownload: () => void;
  onResolveDownload: (resolution: DownloadResolution, applyToAll?: boolean) => void;
  onPermissionEditorChange: (value: PermissionEditor | null) => void;
  onSavePermissions: () => void;
}

export function RemoteOperationDialogs(props: RemoteOperationDialogsProps) {
  return <>
    {props.uploadConflict && <div className="modal-overlay" style={{ zIndex: 1000 }} onClick={props.onCancelUpload}>
      <div className="modal-content" style={{ width: "560px", padding: "28px" }} onClick={(event) => event.stopPropagation()}>
        <h3 style={{ marginTop: 0, fontSize: "18px", color: "var(--text-primary)" }}>Upload Conflict</h3>
        <p style={{ fontSize: "14px", color: "var(--text-secondary)", marginBottom: "20px" }}>The file <strong style={{ color: "var(--text-primary)" }}>{props.uploadConflict.fileName}</strong> already exists on the remote server.</p>
        <div style={{ background: "rgba(255,255,255,0.03)", padding: "12px", borderRadius: "6px", fontSize: "12px", marginBottom: "24px", wordBreak: "break-all" }}>
          <div style={{ marginBottom: "6px" }}><span style={{ color: "var(--text-secondary)", marginRight: "8px" }}>Local Path:</span><span style={{ color: "var(--text-primary)" }}>{props.uploadConflict.localPath}</span></div>
          <div><span style={{ color: "var(--text-secondary)", marginRight: "8px" }}>Remote Path:</span><span style={{ color: "var(--text-primary)" }}>{props.uploadConflict.remotePath}</span></div>
        </div>
        <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", flexWrap: "wrap" }}>
          <Button className="modal-btn" onPress={() => props.onResolveUpload("skip")}>Skip</Button><Button className="modal-btn" onPress={() => props.onResolveUpload("skip", true)}>Skip All</Button>
          <Button className="modal-btn primary" onPress={() => props.onResolveUpload("replace")}>Overwrite</Button><Button className="modal-btn primary" onPress={() => props.onResolveUpload("replace", true)}>Overwrite All</Button>
        </div>
      </div>
    </div>}
    {props.downloadConflict && <div className="modal-overlay" style={{ zIndex: 1000 }} onClick={props.onCancelDownload}>
      <div className="modal-content" style={{ width: "520px", padding: "28px" }} onClick={(event) => event.stopPropagation()}>
        <h3 style={{ marginTop: 0, fontSize: "18px", color: "var(--text-primary)" }}>Download conflict</h3>
        <p style={{ color: "var(--text-secondary)" }}><strong style={{ color: "var(--text-primary)" }}>{props.downloadConflict.fileName}</strong> already exists in the destination folder.</p>
        <p style={{ fontSize: "12px", color: "var(--text-secondary)", overflowWrap: "anywhere" }}>{props.downloadConflict.destination}</p>
        <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", flexWrap: "wrap", marginTop: "22px" }}>
          <Button className="modal-btn" onPress={() => props.onResolveDownload("skip")}>Skip</Button><Button className="modal-btn" onPress={() => props.onResolveDownload("skip", true)}>Skip all</Button>
          <Button className="modal-btn" onPress={() => props.onResolveDownload("keepBoth")}>Keep both</Button><Button className="modal-btn" onPress={() => props.onResolveDownload("keepBoth", true)}>Keep both all</Button>
          <Button className="modal-btn primary" onPress={() => props.onResolveDownload("replace")}>Overwrite</Button><Button className="modal-btn primary" onPress={() => props.onResolveDownload("replace", true)}>Overwrite all</Button>
        </div>
      </div>
    </div>}
    {props.permissionEditor && <div className="modal-overlay" style={{ zIndex: 1000 }} onClick={() => props.onPermissionEditorChange(null)}>
      <div className="modal-content" style={{ width: "410px", padding: "24px" }} onClick={(event) => event.stopPropagation()}>
        <h3 style={{ marginTop: 0, fontSize: "18px", color: "var(--text-primary)" }}>Permissions</h3>
        <p style={{ marginTop: "-8px", fontSize: "13px", color: "var(--text-secondary)", overflowWrap: "anywhere" }}>{props.permissionEditor.entry.name}</p>
        <div className="permission-editor-grid">
          <span />{(["Read", "Write", "Execute"] as const).map((label) => <span key={label}>{label}</span>)}
          {(["Owner", "Group", "Others"] as const).map((group, groupIndex) => <Fragment key={group}><span>{group}</span>{[0o400, 0o200, 0o100].map((ownerBit, bitIndex) => { const bit = ownerBit >> (groupIndex * 3); return <label key={`${group}-${bit}`}><input type="checkbox" checked={Boolean(props.permissionEditor!.mode & bit)} onChange={() => props.onPermissionEditorChange({ ...props.permissionEditor!, mode: props.permissionEditor!.mode ^ bit })} /><span className="sr-only">{group} {bitIndex}</span></label>; })}</Fragment>)}
        </div>
        <div className="permission-editor-preview">{formatPermissions(props.permissionEditor.mode)} · {props.permissionEditor.mode.toString(8).padStart(3, "0")}</div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "22px" }}><Button className="modal-btn" onPress={() => props.onPermissionEditorChange(null)}>Cancel</Button><Button className="modal-btn primary" onPress={props.onSavePermissions}>Apply</Button></div>
      </div>
    </div>}
  </>;
}
