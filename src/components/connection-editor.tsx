import { open } from "@tauri-apps/plugin-dialog";
import { Activity, Key, Link, Loader2, Save, Sliders, X } from "lucide-react";
import { Button, DialogTrigger, Input, Label, Popover, TextField } from "react-aria-components";
import { getProfileIcon } from "../icons";
import type { ConnectionProfile } from "../types";

interface ConnectionEditorProps {
  profile: ConnectionProfile | undefined;
  editing: boolean;
  profileName: string;
  host: string;
  port: string;
  username: string;
  secret: string;
  identityFile?: string;
  icon: string;
  color: string;
  connecting: boolean;
  testing: boolean;
  customizeDialog: React.ReactNode;
  onProfileNameChange: (value: string) => void;
  onHostChange: (value: string) => void;
  onPortChange: (value: string) => void;
  onUsernameChange: (value: string) => void;
  onSecretChange: (value: string) => void;
  onIdentityFileChange: (value: string | undefined) => void;
  onBackToGroup: (groupId: string) => void;
  onEdit: () => void;
  onCancel: () => void;
  onConnect: () => void;
  onSubmit: (event: React.FormEvent) => void;
  onTest: () => void;
  onSave: () => void;
}

export function ConnectionEditor(props: ConnectionEditorProps) {
  const Icon = getProfileIcon(props.icon);

  if (!props.editing && props.profile) {
    return <div className="read-mode-container">
      <div className="read-mode-card">
        {props.profile.groupId && <Button aria-label="Back to group" className="close-card-btn" onPress={() => props.onBackToGroup(props.profile!.groupId!)} style={{ position: "absolute", top: "20px", right: "20px", background: "transparent", border: 0, color: "var(--text-secondary)", cursor: "default", display: "flex", alignItems: "center", justifyContent: "center", padding: "4px", borderRadius: "50%" }}><X size={16} /></Button>}
        <DialogTrigger>
          <Button className="read-mode-header">
            <div className="read-mode-icon-container" style={{ backgroundColor: props.color || "#161b22" }}><Icon size={26} style={{ color: "#fff" }} /></div>
            <h2 className="read-mode-title">{props.profileName || props.host}</h2>
          </Button>
          <Popover placement="bottom" className="customize-popover">{props.customizeDialog}</Popover>
        </DialogTrigger>
        <div className="read-mode-details">
          <div className="read-mode-row"><span className="read-mode-label">Host Address</span><span className="read-mode-value">{props.host}</span></div>
          <div className="read-mode-row"><span className="read-mode-label">Port Number</span><span className="read-mode-value">{props.port}</span></div>
          <div className="read-mode-row"><span className="read-mode-label">SSH User</span><span className="read-mode-value">{props.username}</span></div>
          <div className="read-mode-row"><span className="read-mode-label">Auth Method</span><span className="read-mode-value">{props.identityFile ? `SSH Private Key (${props.identityFile.split("/").pop()})` : props.secret ? "Password (Saved)" : "Automatic"}</span></div>
        </div>
        <div className="read-mode-actions">
          <Button type="button" isDisabled={props.connecting} className="connect-btn" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }} onPress={props.onConnect}>
            {props.connecting ? <Loader2 className="animate-spin" size={15} /> : <Link size={14} />}<span>{props.connecting ? "Connecting…" : "Connect to Server"}</span>
          </Button>
          <Button type="button" className="edit-settings-btn" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }} onPress={props.onEdit}><Sliders size={14} /><span>Edit Connection Settings</span></Button>
        </div>
      </div>
    </div>;
  }

  return <div className="read-mode-container">
    <div className="read-mode-card">
      <Button aria-label="Cancel editing" className="close-card-btn" onPress={props.onCancel} style={{ position: "absolute", top: "20px", right: "20px", background: "transparent", border: 0, color: "var(--text-secondary)", cursor: "default", display: "flex", alignItems: "center", justifyContent: "center", padding: "4px", borderRadius: "50%" }}><X size={16} /></Button>
      <DialogTrigger>
        <Button className="read-mode-header">
          <div className="read-mode-icon-container" style={{ backgroundColor: props.color || "#161b22" }}><Icon size={26} style={{ color: "#fff" }} /></div>
          <h2 className="read-mode-title">{props.profileName || "New Connection"}</h2>
        </Button>
        <Popover placement="bottom" className="customize-popover">{props.customizeDialog}</Popover>
      </DialogTrigger>
      <form onSubmit={props.onSubmit} className="connect-card">
        <TextField value={props.profileName} onChange={props.onProfileNameChange} isRequired style={{ marginBottom: "18px" }}><Label>Connection Name</Label><Input placeholder="E.g., Production Server" autoCapitalize="none" spellCheck={false} /></TextField>
        <div className="form-grid-2" style={{ marginBottom: "18px" }}>
          <TextField value={props.host} onChange={props.onHostChange} isRequired><Label>Host</Label><Input autoFocus placeholder="sftp.example.com" autoCapitalize="none" spellCheck={false} /></TextField>
          <TextField value={props.port} onChange={props.onPortChange} isRequired><Label>Port</Label><Input placeholder="22" autoCapitalize="none" spellCheck={false} /></TextField>
        </div>
        <TextField value={props.username} onChange={props.onUsernameChange} isRequired style={{ marginBottom: "18px" }}><Label>Username</Label><Input placeholder="username" autoCapitalize="none" spellCheck={false} /></TextField>
        <TextField value={props.secret} onChange={props.onSecretChange} type="password" style={{ marginBottom: "18px" }}><Label>Password or Key Passphrase <span>optional</span></Label><Input placeholder="password" /></TextField>
        <div className="key-picker-container" style={{ marginBottom: "24px" }}>
          <Label>SSH Private Key <span>optional</span></Label>
          <div style={{ display: "flex", gap: "8px" }}>
            <Button type="button" className={`key-picker ${props.identityFile ? "has-key" : ""}`} onPress={() => void open({ multiple: false, directory: false, title: "Choose an SSH private key" }).then((path) => typeof path === "string" && props.onIdentityFileChange(path))}>
              <span style={{ display: "flex", alignItems: "center", gap: "6px" }}><Key size={13} />{props.identityFile ? props.identityFile.split("/").pop() : "Choose private key file…"}</span>
            </Button>
            {props.identityFile && <Button type="button" aria-label="Remove key" style={{ padding: "8px 12px", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", background: "rgba(239, 68, 68, 0.08)", color: "var(--error-color)", display: "flex", alignItems: "center", justifyContent: "center" }} onPress={() => props.onIdentityFileChange(undefined)}><X size={14} /></Button>}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ display: "flex", gap: "10px" }}>
            <Button type="button" className="edit-card-secondary-btn" isDisabled={props.connecting || props.testing} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }} onPress={props.onTest}>{props.testing ? <Loader2 className="animate-spin" size={13} /> : <Activity size={13} />}<span>Test Connection</span></Button>
            <Button type="button" className="edit-card-secondary-btn" isDisabled={props.connecting || props.testing} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }} onPress={props.onSave}><Save size={13} /><span>Save</span></Button>
          </div>
          <Button type="submit" isDisabled={props.connecting || props.testing} className="connect-btn" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", width: "100%" }}>{props.connecting ? <Loader2 className="animate-spin" size={15} /> : <Link size={14} />}<span>{props.connecting ? "Connecting…" : "Save and Connect"}</span></Button>
        </div>
      </form>
    </div>
  </div>;
}
