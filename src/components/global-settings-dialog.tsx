import { Button } from "react-aria-components";
import { X } from "lucide-react";
import type { CredentialStorage } from "../types";

export type ViewMode = "file" | "split" | "terminal" | "local";

interface GlobalSettingsDialogProps {
  open: boolean;
  unsafeStorageConfirmOpen: boolean;
  credentialStorage: CredentialStorage;
  showHiddenFiles: boolean;
  confirmBeforeDelete: boolean;
  defaultViewMode: ViewMode;
  onClose: () => void;
  onUnsafeStorageConfirmOpenChange: (open: boolean) => void;
  onCredentialStorageChange: (storage: CredentialStorage) => void;
  onShowHiddenFilesChange: (value: boolean) => void;
  onConfirmBeforeDeleteChange: (value: boolean) => void;
  onDefaultViewModeChange: (value: ViewMode) => void;
}

function SettingSwitch({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return <button role="switch" aria-checked={checked} onClick={onChange} style={{ width: "44px", height: "24px", borderRadius: "12px", background: checked ? "var(--accent-color)" : "rgba(255,255,255,0.15)", position: "relative", border: "none", cursor: "pointer", transition: "background 0.2s", padding: 0, flexShrink: 0 }}>
    <span style={{ width: "20px", height: "20px", borderRadius: "50%", background: "#fff", position: "absolute", top: "2px", left: checked ? "22px" : "2px", transition: "left 0.2s ease-in-out", boxShadow: "0 2px 4px rgba(0,0,0,0.2)" }} />
  </button>;
}

function SettingRow({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "28px" }}>
    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <label style={{ fontSize: "14px", fontWeight: 600, color: "var(--text-primary)", textAlign: "left" }}>{title}</label>
      <span style={{ fontSize: "12px", color: "var(--text-secondary)", textAlign: "left", lineHeight: "1.5" }}>{description}</span>
    </div>
    {children}
  </div>;
}

export function GlobalSettingsDialog(props: GlobalSettingsDialogProps) {
  const useKeychain = props.credentialStorage === "keychain";
  return <>
    {props.open && <div className="modal-overlay" onClick={props.onClose}>
      <div className="modal-content" onClick={(event) => event.stopPropagation()} style={{ width: "560px", padding: "28px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", paddingBottom: "14px", marginBottom: "20px" }}>
          <h3 style={{ margin: 0, fontSize: "17px", fontWeight: 600, color: "var(--text-primary)" }}>Global Settings</h3>
          <Button onPress={props.onClose} style={{ background: "transparent", border: 0, color: "var(--text-secondary)", cursor: "pointer", padding: 0 }}><X size={18} /></Button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
          <SettingRow title="Use System Keychain" description="Store passwords securely in macOS Keychain / Windows Credential Manager.">
            <SettingSwitch checked={useKeychain} onChange={() => useKeychain ? props.onUnsafeStorageConfirmOpenChange(true) : props.onCredentialStorageChange("keychain")} />
          </SettingRow>
          <SettingRow title="Show Hidden Files" description="Show dotfiles (like .git, .env, .gitignore) in file explorer.">
            <SettingSwitch checked={props.showHiddenFiles} onChange={() => props.onShowHiddenFilesChange(!props.showHiddenFiles)} />
          </SettingRow>
          <SettingRow title="Confirm Before Delete" description="Ask for confirmation before permanently deleting files.">
            <SettingSwitch checked={props.confirmBeforeDelete} onChange={() => props.onConfirmBeforeDeleteChange(!props.confirmBeforeDelete)} />
          </SettingRow>
          <SettingRow title="Default View Mode" description="Choose the default layout style when opening connections.">
            <select value={props.defaultViewMode} onChange={(event) => props.onDefaultViewModeChange(event.target.value as ViewMode)} style={{ background: "#0d1117", border: "1px solid rgba(255, 255, 255, 0.15)", color: "var(--text-primary)", padding: "6px 12px", borderRadius: "6px", outline: "none", fontSize: "13px", cursor: "pointer" }}>
              <option value="terminal">Terminal Only</option><option value="file">File Manager Only</option><option value="split">Split View (Both)</option><option value="local">Local Explorer Only</option>
            </select>
          </SettingRow>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "28px", paddingTop: "14px", borderTop: "1px solid rgba(255, 255, 255, 0.08)" }}><Button className="modal-btn primary" onPress={props.onClose}>Done</Button></div>
      </div>
    </div>}
    {props.unsafeStorageConfirmOpen && <div className="modal-overlay" onClick={() => props.onUnsafeStorageConfirmOpenChange(false)}>
      <div className="modal-content" onClick={(event) => event.stopPropagation()} style={{ width: "440px", padding: "24px" }}>
        <h3 style={{ marginTop: 0 }}>Save passwords locally?</h3>
        <p>This stores passwords unencrypted in FFTP application data. Passwords are never exported, but anyone with access to this Mac account can read them.</p>
        <div className="dialog-actions">
          <Button onPress={() => props.onUnsafeStorageConfirmOpenChange(false)}>Keep Keychain</Button>
          <Button className="danger" onPress={() => { props.onCredentialStorageChange("local"); props.onUnsafeStorageConfirmOpenChange(false); }}>I understand, use local storage</Button>
        </div>
      </div>
    </div>}
  </>;
}
