import { useEffect, useRef, useState } from "react";
import { Button, Dialog, DialogTrigger, Heading, Input, Label, Modal, TextField, Popover } from "react-aria-components";
import { open, save } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { Pencil, Trash2, X, Link, Sliders, Folder, FolderMinus, FolderOpen } from "lucide-react";
import { backend } from "./api";
import type { AuthPrompt, ConnectInput, ConnectResult, ConnectionProfile, ConnectionGroup, CredentialStorage } from "./types";
import Workspace from "./Workspace";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { PROFILE_COLORS, PROFILE_ICONS, getProfileIcon } from "./icons";
import { getLocalPassword, importedProfilesSchema, loadProfileState, saveLocalPassword, saveProfileState } from "./storage";
import { ProfileCustomizeDialog } from "./components/profile-customize-dialog";
import { ProfileSidebar } from "./components/profile-sidebar";
import { ConnectionEditor } from "./components/connection-editor";
import { GlobalSettingsDialog } from "./components/global-settings-dialog";

interface ActiveConnection {
  id: string;
  homeToken: string;
  profile: ConnectionProfile;
}

interface Toast {
  id: string;
  type: "success" | "error" | "info";
  message: string;
}

function App() {
  const [profileName, setProfileName] = useState("");
  const [host, setHost] = useState("");
  const [username, setUsername] = useState("");
  const [port, setPort] = useState("22");
  const [secret, setSecret] = useState("");
  const [identityFile, setIdentityFile] = useState<string>();
  const [selectedIcon, setSelectedIcon] = useState("server");
  const [selectedColor, setSelectedColor] = useState("#161b22");

  const [profiles, setProfiles] = useState<ConnectionProfile[]>([]);
  const [groups, setGroups] = useState<ConnectionGroup[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [expandedGroupIds, setExpandedGroupIds] = useState<string[]>([]);

  // Creation mode in the center panel: "connection" | "group" | null
  const [creationMode, setCreationMode] = useState<"connection" | "group" | null>(null);
  const [newConnectionParentGroupId, setNewConnectionParentGroupId] = useState<string | null>(null);

  // Group Form State
  const [editingGroup, setEditingGroup] = useState<ConnectionGroup | null>(null);
  const [groupFormName, setGroupFormName] = useState("");
  const [groupFormColor, setGroupFormColor] = useState("#161b22");
  const [groupFormIcon, setGroupFormIcon] = useState("folder");

  // Context Menu State
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    profileId?: string;
    groupId?: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);

  const [activeConnections, setActiveConnections] = useState<ActiveConnection[]>([]);
  const [currentConnectionId, setCurrentConnectionId] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const [toasts, setToasts] = useState<Toast[]>([]);
  const [connecting, setConnecting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [pendingInput, setPendingInput] = useState<ConnectInput>();
  const [verification, setVerification] = useState<Extract<ConnectResult, { status: "hostVerificationRequired" }>>();
  const [prompts, setPrompts] = useState<AuthPrompt[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);

  const profilesRef = useRef(profiles);
  useEffect(() => {
    profilesRef.current = profiles;
  }, [profiles]);
  const selectedProfileIdRef = useRef<string | null>(selectedProfileId);
  useEffect(() => {
    selectedProfileIdRef.current = selectedProfileId;
  }, [selectedProfileId]);

  // Global settings
  const [credentialStorage, setCredentialStorage] = useState<CredentialStorage>("keychain");
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [showUnsafeStorageConfirm, setShowUnsafeStorageConfirm] = useState(false);
  const [showHiddenFiles, setShowHiddenFiles] = useState<boolean>(true);
  const [confirmBeforeDelete, setConfirmBeforeDelete] = useState<boolean>(true);
  const [defaultViewMode, setDefaultViewMode] = useState<"file" | "split" | "terminal" | "local">("terminal");
  const useKeychain = credentialStorage === "keychain";
  const useKeychainRef = useRef(useKeychain);
  useEffect(() => {
    useKeychainRef.current = useKeychain;
  }, [useKeychain]);

  useEffect(() => {
    void loadProfileState().then((saved) => {
      setProfiles(saved.profiles);
      setGroups(saved.groups);
      setCredentialStorage(saved.credentialStorage);
      const uKeychain = saved.credentialStorage === "keychain";
      setShowHiddenFiles(saved.showHiddenFiles);
      setConfirmBeforeDelete(saved.confirmBeforeDelete);
      setDefaultViewMode(saved.defaultViewMode);

      const nextProfiles = saved.profiles;
      if (nextProfiles.length > 0) {
        const first = nextProfiles[0];
        setCreationMode(null);
        setSelectedProfileId(first.id);
        setProfileName(first.name || "");
        setHost(first.host);
        setUsername(first.username);
        setPort(String(first.port));
        setIdentityFile(first.identityFile);
        setSelectedIcon(first.icon || "server");
        setSelectedColor(first.color || "#161b22");
        setEditMode(false);

        if (uKeychain) {
          backend.getSavedPassword(first.id)
            .then((pwd) => setSecret(pwd))
            .catch(() => setSecret(""));
        } else void getLocalPassword(first.id).then(setSecret).catch(() => setSecret(""));
      } else {
        selectNewConnection();
      }
    }).catch(() => selectNewConnection());
  }, []);

  useEffect(() => {
    const unlistens = [
      listen("menu-new-window", () => {
        new WebviewWindow(`server-${crypto.randomUUID()}`, { url: "/", title: "FFTP" });
      }),
      listen("menu-new-connection", () => {
        selectNewConnection();
      }),
      listen("menu-toggle-sidebar", () => {
        setSidebarCollapsed((prev) => !prev);
      }),
      listen("menu-import-ssh", () => {
        void importConfig();
      }),
      listen("menu-import-bookmarks", () => {
        void importConnections();
      }),
      listen("menu-export-bookmarks", () => {
        void exportConnections();
      })
    ];
    return () => {
      void Promise.all(unlistens).then((resolved) => resolved.forEach((unlisten) => unlisten()));
    };
  }, []);

  // Global Context Menu Closer
  useEffect(() => {
    const handleCloseMenu = () => setContextMenu(null);
    window.addEventListener("click", handleCloseMenu);
    window.addEventListener("contextmenu", handleCloseMenu);
    return () => {
      window.removeEventListener("click", handleCloseMenu);
      window.removeEventListener("contextmenu", handleCloseMenu);
    };
  }, []);

  // Escape key global listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        if (creationMode === "group") {
          if (profiles.length > 0) {
            selectProfile(profiles[0]);
          } else {
            selectNewConnection();
          }
        } else if (creationMode === "connection") {
          if (profiles.length > 0) {
            selectProfile(profiles[0]);
          }
        } else if (selectedProfileId !== null && editMode) {
          cancelEditing();
        } else if (selectedProfileId !== null && !editMode) {
          const prof = profiles.find((p) => p.id === selectedProfileId);
          if (prof && prof.groupId) {
            setSelectedGroupId(prof.groupId);
            setSelectedProfileId(null);
            setCurrentConnectionId(null);
          }
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [creationMode, selectedProfileId, editMode, profiles]);

  const showToast = (message: string, type: "success" | "error" | "info" = "info") => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  };

  const persistProfiles = async (next: ConnectionProfile[]) => {
    setProfiles(next);
    await saveProfileState({ profiles: next, groups, credentialStorage, showHiddenFiles, confirmBeforeDelete, defaultViewMode });
  };

  const persistGroups = async (next: ConnectionGroup[]) => {
    setGroups(next);
    await saveProfileState({ profiles, groups: next, credentialStorage, showHiddenFiles, confirmBeforeDelete, defaultViewMode });
  };

  const updateProfileMetadata = async (id: string, name: string, icon: string, color: string) => {
    const updated = profiles.map((p) => p.id === id ? { ...p, name, icon, color } : p);
    await persistProfiles(updated);
  };

  const makeInput = (): ConnectInput => {
    if (!host.trim()) throw new Error("Host address is required");
    if (!username.trim()) throw new Error("Username is required");
    const portNum = Number(port) || 22;
    return {
      profile: {
        id: selectedProfileId || crypto.randomUUID(),
        name: profileName.trim() || host.trim(),
        host: host.trim(),
        port: portNum,
        username: username.trim(),
        authMethod: identityFile ? "key" : secret ? "password" : "automatic",
        identityFile,
        fromSshConfig: false,
        icon: selectedIcon,
        color: selectedColor,
        groupId: selectedProfileId
          ? profiles.find(p => p.id === selectedProfileId)?.groupId
          : (newConnectionParentGroupId || undefined),
      },
      secret: secret || undefined,
      answers: [],
      rememberSecret: true,
      trustUnknownHost: false,
      useKeychain: useKeychainRef.current
    };
  };

  const runConnection = async (input: ConnectInput) => {
    setConnecting(true);
    setPendingInput(input);
    try {
      const result = await backend.connect(input);
      if (result.status === "hostVerificationRequired") {
        setVerification(result);
      } else if (result.status === "authenticationRequired") {
        setPrompts(result.prompts);
        setAnswers(result.prompts.map(() => ""));
      } else {
        const nextProfiles = [input.profile, ...profiles.filter((profile) => profile.id !== input.profile.id)].slice(0, 24);
        await persistProfiles(nextProfiles).catch(() => undefined);
        setSelectedProfileId(input.profile.id);
        setSecret("");
        setPendingInput(undefined);
        setVerification(undefined);
        setPrompts([]);

        // Add to active connections list and focus it
        const newConn: ActiveConnection = {
          id: result.connectionId,
          homeToken: result.homeToken,
          profile: input.profile
        };
        setActiveConnections((current) => [...current.filter((c) => c.profile.id !== input.profile.id), newConn]);
        setCurrentConnectionId(result.connectionId);
        setEditMode(false);
        setCreationMode(null);
      }
    } catch (cause) {
      showToast(typeof cause === "string" ? cause : cause instanceof Error ? cause.message : "Connection failed", "error");
    } finally {
      setConnecting(false);
    }
  };

  const testConnection = async () => {
    setTesting(true);
    try {
      const input = makeInput();
      const result = await backend.connect(input);
      if (result.status === "hostVerificationRequired") {
        setVerification(result);
      } else if (result.status === "authenticationRequired") {
        setPrompts(result.prompts);
        setAnswers(result.prompts.map(() => ""));
      } else {
        await backend.disconnect(result.connectionId);
        showToast("Connection test successful!", "success");
      }
    } catch (cause) {
      const msg = typeof cause === "string" ? cause : cause instanceof Error ? cause.message : "Connection test failed";
      showToast(msg, "error");
    } finally {
      setTesting(false);
    }
  };

  const handleCredentialStorage = async (storage: CredentialStorage) => {
    setCredentialStorage(storage);
    await saveProfileState({ profiles, groups, credentialStorage: storage, showHiddenFiles, confirmBeforeDelete, defaultViewMode });
  };

  const handleSaveShowHiddenFiles = async (val: boolean) => {
    setShowHiddenFiles(val);
    await saveProfileState({ profiles, groups, credentialStorage, showHiddenFiles: val, confirmBeforeDelete, defaultViewMode });
  };

  const handleSaveConfirmBeforeDelete = async (val: boolean) => {
    setConfirmBeforeDelete(val);
    await saveProfileState({ profiles, groups, credentialStorage, showHiddenFiles, confirmBeforeDelete: val, defaultViewMode });
  };

  const handleSaveDefaultViewMode = async (val: "file" | "split" | "terminal" | "local") => {
    setDefaultViewMode(val);
    await saveProfileState({ profiles, groups, credentialStorage, showHiddenFiles, confirmBeforeDelete, defaultViewMode: val });
  };

  const handleSaveProfile = async () => {
    try {
      const input = makeInput();
      const nextProfiles = [input.profile, ...profiles.filter((profile) => profile.id !== input.profile.id)].slice(0, 24);
      await persistProfiles(nextProfiles);
      if (input.rememberSecret) {
        if (useKeychain) await backend.savePassword(input.profile.id, secret);
        else await saveLocalPassword(input.profile.id, secret);
      }
      selectProfile(input.profile);
      setEditMode(false);
      setCreationMode(null);
      showToast("Settings saved successfully!", "success");
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Invalid configuration", "error");
    }
  };

  const connectProfile = async (profile: ConnectionProfile) => {
    let pwd = secret;
    if (!pwd && useKeychain) {
      try {
        pwd = await backend.getSavedPassword(profile.id);
      } catch {}
    } else if (!pwd) {
      pwd = await getLocalPassword(profile.id);
    }
    void runConnection({
      profile,
      secret: pwd || undefined,
      answers: [],
      rememberSecret: true,
      trustUnknownHost: false,
      useKeychain: useKeychain
    });
  };

  const handleConnect = (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const input = makeInput();
      void runConnection(input);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Enter a valid SSH server address", "error");
    }
  };

  const importConfig = async () => {
    try {
      const imported = await backend.importSshConfig();
      const known = new Set(profilesRef.current.map((profile) => `${profile.host}:${profile.port}`));
      const next = [...profilesRef.current, ...imported.filter((profile) => !known.has(`${profile.host}:${profile.port}`))];
      await persistProfiles(next);
      showToast("SSH Config imported successfully!", "success");
    } catch (cause) {
      showToast(String(cause), "error");
    }
  };

  const exportConnections = async () => {
    try {
      const path = await save({
        title: "Export Connections JSON",
        defaultPath: "connections.json",
        filters: [{ name: "JSON", extensions: ["json"] }]
      });
      if (!path) return;
      const content = JSON.stringify(profilesRef.current, null, 2);
      await backend.exportConnectionsFile(path, content);
      showToast("Connections exported successfully!", "success");
    } catch (cause) {
      showToast(String(cause), "error");
    }
  };

  const importConnections = async () => {
    try {
      const path = await open({
        multiple: false,
        directory: false,
        title: "Import Connections JSON",
        filters: [{ name: "JSON", extensions: ["json"] }]
      });
      if (typeof path !== "string") return;
      const content = await backend.importConnectionsFile(path);
      const imported = importedProfilesSchema.parse(JSON.parse(content));

      const known = new Set(profilesRef.current.map((p) => p.id));
      const next = [...profilesRef.current, ...imported.filter((p) => !known.has(p.id))];
      await persistProfiles(next);
      showToast("Connections imported successfully!", "success");
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Failed to import connections", "error");
    }
  };

  const selectProfile = (profile: ConnectionProfile) => {
    setCreationMode(null);
    setSelectedProfileId(profile.id);
    setSelectedGroupId(null);
    setProfileName(profile.name || "");
    setHost(profile.host);
    setUsername(profile.username);
    setPort(String(profile.port));
    setIdentityFile(profile.identityFile);
    setSelectedIcon(profile.icon || "server");
    setSelectedColor(profile.color || "#161b22");
    setSecret("");
    setEditMode(false);

    const selectedId = profile.id;
    const password = useKeychain ? backend.getSavedPassword(selectedId) : getLocalPassword(selectedId);
    void password.then((pwd) => {
      if (selectedProfileIdRef.current === selectedId) setSecret(pwd);
    }).catch(() => setSecret(""));

    // Check if already active
    const active = activeConnections.find((c) => c.profile.id === profile.id);
    if (active) {
      setCurrentConnectionId(active.id);
    } else {
      setCurrentConnectionId(null);
    }
  };

  const selectNewConnection = () => {
    const parentGroupId = selectedGroupId;
    setNewConnectionParentGroupId(parentGroupId);
    setSelectedProfileId(null);
    setSelectedGroupId(null);
    setCurrentConnectionId(null);
    setCreationMode("connection");
    setProfileName("");
    setHost("");
    setUsername("");
    setPort("22");
    setIdentityFile(undefined);
    setSelectedIcon("server");
    setSelectedColor("#161b22");
    setSecret("");
    setEditMode(true);
  };

  const selectNewGroup = () => {
    setSelectedProfileId(null);
    setSelectedGroupId(null);
    setCurrentConnectionId(null);
    setCreationMode("group");
    setEditingGroup(null);
    setGroupFormName("");
    setGroupFormColor("#161b22");
    setGroupFormIcon("folder");
  };

  const handleEditProfileClick = (profile: ConnectionProfile) => {
    setCreationMode(null);
    setSelectedProfileId(profile.id);
    setSelectedGroupId(null);
    setCurrentConnectionId(null);
    setProfileName(profile.name || "");
    setHost(profile.host);
    setUsername(profile.username);
    setPort(String(profile.port));
    setIdentityFile(profile.identityFile);
    setSelectedIcon(profile.icon || "server");
    setSelectedColor(profile.color || "#161b22");
    setSecret("");
    setEditMode(true);

    const selectedId = profile.id;
    const password = useKeychain ? backend.getSavedPassword(selectedId) : getLocalPassword(selectedId);
    void password.then((pwd) => {
      if (selectedProfileIdRef.current === selectedId) setSecret(pwd);
    }).catch(() => setSecret(""));
  };

  const disconnectConnection = async (connId: string) => {
    await backend.disconnect(connId).catch(() => undefined);
    setActiveConnections((current) => current.filter((c) => c.id !== connId));
    if (currentConnectionId === connId) {
      setCurrentConnectionId(null);
    }
  };

  const deleteProfile = async (profileId: string) => {
    const profile = profiles.find((p) => p.id === profileId);
    if (!profile) return;

    const active = activeConnections.find((c) => c.profile.id === profileId);
    if (active) {
      await disconnectConnection(active.id);
    }

    const updated = profiles.filter((p) => p.id !== profileId);
    await persistProfiles(updated);

    if (selectedProfileId === profileId) {
      if (updated.length > 0) {
        selectProfile(updated[0]);
      } else {
        selectNewConnection();
      }
    }
  };

  const cancelEditing = () => {
    if (selectedProfileId === null) {
      if (newConnectionParentGroupId) {
        setSelectedGroupId(newConnectionParentGroupId);
        setNewConnectionParentGroupId(null);
        setCreationMode(null);
      } else if (profiles.length > 0) {
        selectProfile(profiles[0]);
      }
    } else {
      const original = profiles.find((p) => p.id === selectedProfileId);
      if (original) {
        selectProfile(original);
      } else {
        setEditMode(false);
      }
    }
  };

  // Group Handlers
  const handleSaveGroup = async () => {
    if (!groupFormName.trim()) {
      showToast("Group name is required", "error");
      return;
    }
    if (editingGroup) {
      const updated = groups.map((g) => g.id === editingGroup.id ? { ...g, name: groupFormName.trim(), color: groupFormColor, icon: groupFormIcon } : g);
      await persistGroups(updated);
      showToast("Group settings saved", "success");
      setEditingGroup(null);
    } else {
      const newGroupId = crypto.randomUUID();
      const newGroup: ConnectionGroup = {
        id: newGroupId,
        name: groupFormName.trim(),
        color: groupFormColor,
        icon: groupFormIcon
      };
      await persistGroups([...groups, newGroup]);
      showToast("Group created successfully", "success");

      // Select the newly created group
      setSelectedGroupId(newGroupId);
      setSelectedProfileId(null);
      setCurrentConnectionId(null);
    }
    setCreationMode(null);
    setGroupFormName("");
  };

  const handleDeleteGroup = async (groupId: string) => {
    const group = groups.find((g) => g.id === groupId);
    if (!group) return;

    // Reset groupId for connections in this group
    const updatedProfiles = profiles.map((p) => p.groupId === groupId ? { ...p, groupId: undefined } : p);
    await persistProfiles(updatedProfiles);

    const updatedGroups = groups.filter((g) => g.id !== groupId);
    await persistGroups(updatedGroups);

    if (selectedGroupId === groupId) {
      setSelectedGroupId(null);
      if (updatedProfiles.length > 0) {
        selectProfile(updatedProfiles[0]);
      } else {
        selectNewConnection();
      }
    }
    showToast("Group deleted", "success");
  };

  const handleMoveToGroup = async (profileId: string, groupId: string | null) => {
    const updated = profiles.map((p) => p.id === profileId ? { ...p, groupId: groupId || undefined } : p);
    await persistProfiles(updated);

    // Auto-collapse any expanded groups that became empty
    const activeGroups = new Set(updated.map((p) => p.groupId).filter(Boolean));
    setExpandedGroupIds((prev) => prev.filter((id) => activeGroups.has(id)));

    showToast(groupId ? "Connection added to group" : "Connection moved to top level", "success");
  };

  const handleReorderProfiles = async (draggedId: string, targetId: string) => {
    const draggedIndex = profiles.findIndex((p) => p.id === draggedId);
    const targetIndex = profiles.findIndex((p) => p.id === targetId);
    if (draggedIndex === -1 || targetIndex === -1 || draggedId === targetId) return;

    const targetProfile = profiles[targetIndex];
    const draggedProfile = profiles[draggedIndex];

    // Inherit the target's group
    const updatedDragged = { ...draggedProfile, groupId: targetProfile.groupId };

    const next = [...profiles];
    next.splice(draggedIndex, 1);

    const newTargetIndex = next.findIndex((p) => p.id === targetId);
    next.splice(newTargetIndex, 0, updatedDragged);

    await persistProfiles(next);
  };

  const handleReorderGroups = async (draggedId: string, targetId: string) => {
    const draggedIndex = groups.findIndex((g) => g.id === draggedId);
    const targetIndex = groups.findIndex((g) => g.id === targetId);
    if (draggedIndex === -1 || targetIndex === -1 || draggedId === targetId) return;

    const next = [...groups];
    const [draggedGroup] = next.splice(draggedIndex, 1);
    const newTargetIndex = next.findIndex((g) => g.id === targetId);
    next.splice(newTargetIndex, 0, draggedGroup);

    await persistGroups(next);
  };

  const toggleGroupExpand = (groupId: string) => {
    const groupProfiles = profilesRef.current.filter((p) => p.groupId === groupId);
    if (groupProfiles.length === 0) return;
    setExpandedGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  };

  const handleContextMenu = (e: React.MouseEvent, profileId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      profileId
    });
  };

  const handleGroupContextMenu = (e: React.MouseEvent, groupId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      groupId
    });
  };

  const renderCustomizeDialog = () => <ProfileCustomizeDialog
    name={profileName}
    color={selectedColor}
    icon={selectedIcon}
    onNameChange={(value) => { setProfileName(value); if (selectedProfileId) void updateProfileMetadata(selectedProfileId, value, selectedIcon, selectedColor); }}
    onColorChange={(value) => { setSelectedColor(value); if (selectedProfileId) void updateProfileMetadata(selectedProfileId, profileName, selectedIcon, value); }}
    onIconChange={(value) => { setSelectedIcon(value); if (selectedProfileId) void updateProfileMetadata(selectedProfileId, profileName, value, selectedColor); }}
  />;

  return (
    <main className="home-split">
      <div className="home-container" style={{ gridTemplateColumns: sidebarCollapsed ? "80px 1fr" : "240px 1fr" }}>
        <ProfileSidebar
          profiles={profiles}
          groups={groups}
          activeConnections={activeConnections}
          selectedProfileId={selectedProfileId}
          selectedGroupId={selectedGroupId}
          currentConnectionId={currentConnectionId}
          editMode={editMode}
          collapsed={sidebarCollapsed}
          expandedGroupIds={expandedGroupIds}
          onClearSelection={() => {
            setSelectedGroupId(null);
            setSelectedProfileId(null);
            setCreationMode(null);
            setCurrentConnectionId(null);
          }}
          onSelectGroup={(id) => {
            setCreationMode(null);
            setSelectedGroupId(id);
            setSelectedProfileId(null);
            setCurrentConnectionId(null);
          }}
          onSelectProfile={(profile) => { setSelectedGroupId(null); selectProfile(profile); }}
          onConnectProfile={(profile) => { void connectProfile(profile); }}
          onEditProfile={handleEditProfileClick}
          onDisconnect={(id) => { void disconnectConnection(id); }}
          onToggleGroup={toggleGroupExpand}
          onProfileContextMenu={handleContextMenu}
          onGroupContextMenu={handleGroupContextMenu}
          onMoveProfile={(profileId, groupId) => { void handleMoveToGroup(profileId, groupId); }}
          onReorderProfiles={(draggedId, targetId) => { void handleReorderProfiles(draggedId, targetId); }}
          onReorderGroups={(draggedId, targetId) => { void handleReorderGroups(draggedId, targetId); }}
          onNewConnection={selectNewConnection}
          onNewGroup={selectNewGroup}
          onOpenSettings={() => setShowSettingsModal(true)}
          onCollapsedChange={setSidebarCollapsed}
        />

      <section className="connect-pane">
          {activeConnections.map((conn) => (
            <div
              key={conn.id}
              style={{
                display: currentConnectionId === conn.id ? "flex" : "none",
                flexDirection: "column",
                flex: 1,
                minHeight: 0,
                width: "100%",
                height: "100%"
              }}
            >
              <Workspace
                id={conn.id}
                homeToken={conn.homeToken}
                profile={conn.profile}
                onDisconnect={() => void disconnectConnection(conn.id)}
                isActive={currentConnectionId === conn.id}
                sidebarCollapsed={sidebarCollapsed}
                showHiddenFiles={showHiddenFiles}
                confirmBeforeDelete={confirmBeforeDelete}
                defaultViewMode={defaultViewMode}
                usesInsecureCredentialStorage={!useKeychain}
                showToast={showToast}
              />
            </div>
          ))}

          {/* Group Grid Dashboard */}
          {selectedGroupId !== null && currentConnectionId === null && creationMode === null && (
            <div
              style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, width: "100%", overflowY: "auto" }}
            >
              <div className="connect-titlebar" data-tauri-drag-region />

              <div className="connect-content" style={{ display: "block", padding: "32px", boxSizing: "border-box" }}>
                {(() => {
                  const group = groups.find((g) => g.id === selectedGroupId);
                  if (!group) return null;
                  return (
                    <div style={{ display: "flex", alignItems: "center", gap: "16px", marginBottom: "28px" }}>
                      <DialogTrigger>
                        <Button
                          className="read-mode-header"
                          style={{
                            display: "flex",
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "flex-start",
                            gap: "16px",
                            padding: 0,
                            background: "transparent",
                            border: 0,
                            textAlign: "left",
                            cursor: "pointer",
                            width: "auto",
                            marginBottom: 0
                          }}
                        >
                           <div className="read-mode-icon-container" style={{
                            width: "48px",
                            height: "48px",
                            borderRadius: "var(--radius-md)",
                            backgroundColor: group.color || "#161b22",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: "#fff",
                            flexShrink: 0,
                            margin: 0
                          }}>
                            {(() => {
                              const GroupIconComp = getProfileIcon(group.icon, Folder);
                              return <GroupIconComp size={22} />;
                            })()}
                          </div>
                          <div>
                            <h1 style={{ margin: 0, fontSize: "20px", fontWeight: 600, color: "var(--text-primary)" }}>
                              {group.name}
                            </h1>
                            <p style={{ margin: "4px 0 0 0", fontSize: "13px", color: "var(--text-secondary)" }}>
                              {(() => {
                                const count = profiles.filter((p) => p.groupId === selectedGroupId).length;
                                return `${count} ${count === 1 ? "saved connection" : "saved connections"}`;
                              })()}
                            </p>
                          </div>
                        </Button>
                        <Popover placement="bottom start" className="customize-popover">
                          <Dialog className="dialog customize-dialog" style={{ padding: 0, border: 0, background: "transparent", boxShadow: "none" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
                              <Heading slot="title" style={{ fontSize: "14px", fontWeight: 600 }}>Customize Group</Heading>
                            </div>

                            <TextField value={group.name} onChange={(val) => {
                              const updated = groups.map((g) => g.id === group.id ? { ...g, name: val } : g);
                              void persistGroups(updated);
                            }}>
                              <Label className="picker-label">Group Name</Label>
                              <Input placeholder="Production" autoCapitalize="none" spellCheck={false} style={{ marginBottom: "16px", width: "100%", boxSizing: "border-box" }} />
                            </TextField>

                            <span className="picker-label">Color</span>
                            <div className="color-swatch-list" style={{ marginBottom: "16px" }}>
                              {PROFILE_COLORS.map((c) => (
                                <Button
                                  key={c.value}
                                  aria-label={c.name}
                                  className={`color-swatch-btn ${group.color === c.value ? "active" : ""}`}
                                  style={{ backgroundColor: c.value }}
                                  onPress={() => {
                                    const updated = groups.map((g) => g.id === group.id ? { ...g, color: c.value } : g);
                                    void persistGroups(updated);
                                  }}
                                />
                              ))}
                            </div>

                            <span className="picker-label">Icon</span>
                            <div className="icon-picker-list">
                              {PROFILE_ICONS.map((ico) => {
                                const IconComp = ico.component;
                                return (
                                  <Button
                                    key={ico.name}
                                    className={`icon-picker-btn ${group.icon === ico.name || (!group.icon && ico.name === "folder") ? "active" : ""}`}
                                    onPress={() => {
                                      const updated = groups.map((g) => g.id === group.id ? { ...g, icon: ico.name } : g);
                                      void persistGroups(updated);
                                    }}
                                  >
                                    <IconComp size={14} />
                                    <span>{ico.label}</span>
                                  </Button>
                                );
                              })}
                            </div>
                          </Dialog>
                        </Popover>
                      </DialogTrigger>
                    </div>
                  );
                })()}

                 <div className="connections-grid" style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(285px, 1fr))",
                  gap: "12px"
                }}>
                  {profiles.filter((p) => p.groupId === selectedGroupId).map((profile) => {
                    const Icon = getProfileIcon(profile.icon);
                    return (
                      <div
                        key={profile.id}
                        className="connection-grid-card"
                        onClick={() => {
                          setSelectedProfileId(profile.id);
                          setSelectedGroupId(null);
                          setEditMode(false);
                        }}
                        onContextMenu={(e) => handleContextMenu(e, profile.id)}
                      >
                        {/* Icon */}
                        <div style={{
                          width: "36px",
                          height: "36px",
                          borderRadius: "var(--radius-md)",
                          backgroundColor: profile.color || "#161b22",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "#fff",
                          flexShrink: 0,
                          boxShadow: `0 4px 12px ${profile.color ? `${profile.color}25` : "rgba(0,0,0,0.2)"}`
                        }}>
                          <Icon size={16} />
                        </div>

                        {/* Name and Host Details */}
                        <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1, gap: "2px", textAlign: "left" }}>
                          <strong style={{ fontSize: "13px", fontWeight: 600, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {profile.name}
                          </strong>
                          <span style={{
                            fontFamily: "monospace",
                            fontSize: "10px",
                            color: "var(--text-secondary)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap"
                          }}>
                            {profile.username}@{profile.host}:{profile.port}
                          </span>
                        </div>

                        {/* Actions: Connect & Settings */}
                        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                          <Button
                            className="connect-btn"
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              padding: "6px 12px",
                              fontSize: "11px",
                              fontWeight: 600,
                              height: "28px",
                              borderRadius: "6px",
                              boxSizing: "border-box",
                              cursor: "pointer"
                            }}
                            onClick={(e) => e.stopPropagation()}
                            onPress={() => connectProfile(profile)}
                          >
                            <span>Connect</span>
                          </Button>
                          <Button
                            className="sidebar-action-btn"
                            style={{
                              padding: "6px",
                              borderRadius: "4px",
                              background: "rgba(255, 255, 255, 0.03)",
                              color: "var(--text-secondary)",
                              cursor: "pointer"
                            }}
                            onClick={(e) => e.stopPropagation()}
                            onPress={() => {
                              setSelectedProfileId(profile.id);
                              setSelectedGroupId(null);
                              setEditMode(true);
                            }}
                          >
                            <Sliders size={12} />
                          </Button>
                        </div>
                      </div>
                    );
                  })}

                  {profiles.filter((p) => p.groupId === selectedGroupId).length === 0 && (
                    <div style={{
                      gridColumn: "1 / -1",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: "60px 0",
                      color: "var(--text-secondary)",
                      textAlign: "center"
                    }}>
                      <FolderOpen size={36} style={{ marginBottom: "12px", opacity: 0.4 }} />
                      <p style={{ margin: 0, fontSize: "14px", fontWeight: 500 }}>This group is empty</p>
                      <p style={{ margin: "6px 0 0 0", fontSize: "12px", opacity: 0.6 }}>Drag and drop connections from the sidebar into this folder.</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Unconnected layout */}
          {selectedGroupId === null && currentConnectionId === null && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                flex: 1,
                minHeight: 0,
                width: "100%",
                overflowY: "auto"
              }}
            >
              <div className="connect-titlebar" data-tauri-drag-region />

              <div className="connect-content">
                {creationMode === "group" ? (
                  /* NEW GROUP CREATION FORM IN CENTER */
                  <div className="read-mode-container">
                    <div className="read-mode-card">
                      {/* Close button */}
                      <Button
                        aria-label="Cancel editing"
                        className="close-card-btn"
                        onPress={() => {
                          if (profiles.length > 0) {
                            selectProfile(profiles[0]);
                          } else {
                            selectNewConnection();
                          }
                        }}
                        style={{
                          position: "absolute",
                          top: "20px",
                          right: "20px",
                          background: "transparent",
                          border: 0,
                          color: "var(--text-secondary)",
                          cursor: "default",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: "4px",
                          borderRadius: "50%"
                        }}
                      >
                        <X size={16} />
                      </Button>

                      <div className="read-mode-header" style={{ cursor: "default" }}>
                        <div className="read-mode-icon-container" style={{ backgroundColor: groupFormColor || "#161b22", margin: "0 auto 14px auto" }}>
                          {(() => {
                            const FormIcon = getProfileIcon(groupFormIcon, Folder);
                            return <FormIcon size={26} style={{ color: "#fff" }} />;
                          })()}
                        </div>
                        <h2 className="read-mode-title" style={{ margin: 0 }}>
                          {groupFormName || "New Group"}
                        </h2>
                      </div>

                      <div className="connect-card" style={{ width: "100%" }}>
                        <TextField value={groupFormName} onChange={setGroupFormName} autoFocus style={{ display: "flex", flexDirection: "column", gap: "6px", marginBottom: "18px" }}>
                          <Label style={{ fontSize: "12px", fontWeight: 500, color: "var(--text-secondary)" }}>Group Name</Label>
                          <Input placeholder="E.g., Production, Staging" autoCapitalize="none" spellCheck={false} style={{ width: "100%", boxSizing: "border-box" }} />
                        </TextField>

                        <span style={{ display: "block", fontSize: "12px", fontWeight: 500, color: "var(--text-secondary)", marginBottom: "8px" }}>Group Color</span>
                        <div className="color-swatch-list" style={{ marginBottom: "18px", display: "flex", flexWrap: "wrap", gap: "8px" }}>
                          {PROFILE_COLORS.map((c) => (
                            <Button
                              key={c.value}
                              aria-label={c.name}
                              className={`color-swatch-btn ${groupFormColor === c.value ? "active" : ""}`}
                              style={{ backgroundColor: c.value, width: "20px", height: "20px", borderRadius: "50%", border: groupFormColor === c.value ? "2px solid #fff" : "none", cursor: "pointer", transition: "transform 0.15s ease" }}
                              onPress={() => setGroupFormColor(c.value)}
                            />
                          ))}
                        </div>

                        <span style={{ display: "block", fontSize: "12px", fontWeight: 500, color: "var(--text-secondary)", marginBottom: "8px" }}>Group Icon</span>
                        <div className="icon-picker-list" style={{ marginBottom: "24px" }}>
                          {PROFILE_ICONS.map((ico) => {
                            const IconComp = ico.component;
                            return (
                              <Button
                                key={ico.name}
                                className={`icon-picker-btn ${groupFormIcon === ico.name ? "active" : ""}`}
                                onPress={() => setGroupFormIcon(ico.name)}
                              >
                                <IconComp size={14} />
                                <span>{ico.label}</span>
                              </Button>
                            );
                          })}
                        </div>

                        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                          <div style={{ display: "flex", gap: "10px" }}>
                            <Button
                              type="button"
                              className="edit-card-secondary-btn"
                              style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", height: "38px" }}
                              onPress={() => {
                                if (profiles.length > 0) {
                                  selectProfile(profiles[0]);
                                } else {
                                  selectNewConnection();
                                }
                              }}
                            >
                              <span>Cancel</span>
                            </Button>
                            <Button
                              className="connect-btn"
                              style={{ flex: 1, padding: "10px 16px", background: "var(--accent-color)", color: "#fff", border: 0, borderRadius: "var(--radius-md)", cursor: "pointer", height: "38px", boxSizing: "border-box" }}
                              onPress={handleSaveGroup}
                            >
                              Create Group
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : selectedProfileId !== null || creationMode === "connection" ? (
                  <ConnectionEditor
                    profile={profiles.find((profile) => profile.id === selectedProfileId)}
                    editing={editMode || creationMode === "connection"}
                    profileName={profileName}
                    host={host}
                    port={port}
                    username={username}
                    secret={secret}
                    identityFile={identityFile}
                    icon={selectedIcon}
                    color={selectedColor}
                    connecting={connecting}
                    testing={testing}
                    customizeDialog={renderCustomizeDialog()}
                    onProfileNameChange={setProfileName}
                    onHostChange={setHost}
                    onPortChange={setPort}
                    onUsernameChange={setUsername}
                    onSecretChange={setSecret}
                    onIdentityFileChange={setIdentityFile}
                    onBackToGroup={(groupId) => {
                      setSelectedGroupId(groupId);
                      setSelectedProfileId(null);
                      setCurrentConnectionId(null);
                    }}
                    onEdit={() => setEditMode(true)}
                    onCancel={cancelEditing}
                    onConnect={() => {
                      const profile = profiles.find((item) => item.id === selectedProfileId);
                      if (profile) void connectProfile(profile);
                    }}
                    onSubmit={handleConnect}
                    onTest={() => { void testConnection(); }}
                    onSave={() => { void handleSaveProfile(); }}
                  />
                ) : (
                  /* NO ACTIVE CONNECTION OR GROUP SELECTED (KITTEN EMPTY STATE) */
                  <div style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    flex: 1,
                    height: "100%",
                    minHeight: "450px",
                    color: "var(--text-secondary)",
                    padding: "40px",
                    boxSizing: "border-box"
                  }}>
                    <pre style={{
                      fontFamily: "monospace",
                      fontSize: "14px",
                      lineHeight: "1.25",
                      color: "var(--accent-color)",
                      margin: "0 0 24px 0",
                      opacity: 0.85,
                      textShadow: "0 0 20px var(--accent-color)"
                    }}>
{`      /\\_/\\
     ( o.o )
      > ^ <
     /     \\
    |       |  ~
    (_______)_)`}
                    </pre>
                    <h3 style={{ margin: "0 0 8px 0", fontSize: "16px", fontWeight: 600, color: "var(--text-primary)" }}>
                      No Connection Selected
                    </h3>
                    <p style={{ margin: 0, fontSize: "13px", opacity: 0.6, maxWidth: "280px", textAlign: "center", lineHeight: "1.5" }}>
                      Select a connection or group from the sidebar, or create a new one to get started.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Global Toast Notification Container */}
      <div className="toast-container" style={{
        position: "fixed",
        top: "76px",
        right: "24px",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        zIndex: 9999,
        pointerEvents: "none"
      }}>
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`toast-item toast-${toast.type}`}
            style={{
              pointerEvents: "auto",
              display: "flex",
              alignItems: "center",
              gap: "10px",
              padding: "12px 16px",
              borderRadius: "var(--radius-md)",
              fontSize: "13px",
              fontWeight: 500,
              boxShadow: "0 8px 30px rgba(0, 0, 0, 0.35)",
              border: toast.type === "success"
                ? "1px solid rgba(16, 185, 129, 0.2)"
                : toast.type === "error"
                ? "1px solid rgba(239, 68, 68, 0.2)"
                : "1px solid var(--border-color)",
              background: toast.type === "success"
                ? "rgba(16, 185, 129, 0.12)"
                : toast.type === "error"
                ? "rgba(239, 68, 68, 0.12)"
                : "rgba(30, 35, 48, 0.9)",
              color: toast.type === "success"
                ? "#34d399"
                : toast.type === "error"
                ? "#f87171"
                : "var(--text-primary)",
              backdropFilter: "blur(12px)",
              WebkitBackdropFilter: "blur(12px)",
              minWidth: "260px",
              maxWidth: "400px",
              animation: "toast-fade-in 0.25s cubic-bezier(0.16, 1, 0.3, 1) forwards"
            }}
          >
            <span style={{
              width: "6px",
              height: "6px",
              borderRadius: "50%",
              backgroundColor: toast.type === "success"
                ? "#34d399"
                : toast.type === "error"
                ? "#f87171"
                : "var(--accent-color)",
              flexShrink: 0
            }} />
            <span style={{ flex: 1, lineHeight: "1.4", textAlign: "left" }}>{toast.message}</span>
            <Button
              className="toast-close-btn"
              style={{
                background: "transparent",
                border: 0,
                color: "inherit",
                opacity: 0.6,
                cursor: "pointer",
                padding: "2px",
                display: "flex",
                alignItems: "center"
              }}
              onPress={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
            >
              <X size={14} />
            </Button>
          </div>
        ))}
      </div>

      {/* Floating Context Menu */}
      {contextMenu && (
        <div
          style={{
            position: "fixed",
            top: contextMenu.y,
            left: contextMenu.x,
            zIndex: 10000,
            background: "var(--bg-surface)",
            border: "1px solid var(--border-color)",
            borderRadius: "var(--radius-md)",
            boxShadow: "0 10px 25px rgba(0, 0, 0, 0.5)",
            padding: "4px",
            minWidth: "180px",
            pointerEvents: "auto"
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {(() => {
            if (confirmDelete) {
              const isGroup = Boolean(contextMenu.groupId);
              const targetId = contextMenu.groupId || contextMenu.profileId;
              const targetName = isGroup
                ? groups.find((g) => g.id === targetId)?.name
                : profiles.find((p) => p.id === targetId)?.name;

              return (
                <div style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  padding: "16px",
                  boxSizing: "border-box",
                  minWidth: "200px"
                }}>
                  {/* Warning/Trash Icon */}
                  <div style={{
                    width: "32px",
                    height: "32px",
                    borderRadius: "50%",
                    backgroundColor: "rgba(239, 68, 68, 0.15)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#ef4444",
                    marginBottom: "10px"
                  }}>
                    <Trash2 size={16} />
                  </div>

                  {/* Confirmation text */}
                  <div style={{
                    fontSize: "12px",
                    fontWeight: 500,
                    color: "var(--text-secondary)",
                    textAlign: "center",
                    lineHeight: "1.4",
                    marginBottom: "14px"
                  }}>
                    Delete {isGroup ? "group" : "connection"}
                    <div style={{
                      fontSize: "13px",
                      fontWeight: 600,
                      color: "var(--text-primary)",
                      marginTop: "2px",
                      wordBreak: "break-all"
                    }}>
                      "{targetName}"?
                    </div>
                  </div>

                  {/* Buttons */}
                  <div style={{ display: "flex", gap: "8px", width: "100%" }}>
                    <Button
                      style={{
                        flex: 1,
                        background: "#ef4444",
                        color: "#fff",
                        border: 0,
                        borderRadius: "var(--radius-md)",
                        fontSize: "12px",
                        fontWeight: 600,
                        padding: "8px 0",
                        height: "32px",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        transition: "all var(--transition-fast)",
                        boxShadow: "0 2px 8px rgba(239, 68, 68, 0.3)"
                      }}
                      onPress={() => {
                        setContextMenu(null);
                        setConfirmDelete(false);
                        if (isGroup) {
                          void handleDeleteGroup(targetId!);
                        } else {
                          void deleteProfile(targetId!);
                        }
                      }}
                    >
                      Delete
                    </Button>
                    <Button
                      style={{
                        flex: 1,
                        background: "rgba(255, 255, 255, 0.05)",
                        color: "var(--text-secondary)",
                        border: "1px solid rgba(255, 255, 255, 0.08)",
                        borderRadius: "var(--radius-md)",
                        fontSize: "12px",
                        fontWeight: 500,
                        padding: "8px 0",
                        height: "32px",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        transition: "all var(--transition-fast)"
                      }}
                      onPress={() => {
                        setConfirmDelete(false);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              );
            }

            if (contextMenu.groupId) {
              const group = groups.find((g) => g.id === contextMenu.groupId);
              if (!group) return null;
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                  <Button
                    className="action-menu-item"
                    style={{ color: "var(--error-color)" }}
                    onPress={() => {
                      setConfirmDelete(true);
                    }}
                  >
                    <Trash2 size={13} />
                    <span>Delete Group</span>
                  </Button>
                </div>
              );
            }

            const profile = profiles.find((p) => p.id === contextMenu.profileId);
            if (!profile) return null;
            return (
              <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                <Button
                  className="action-menu-item"
                  onPress={() => {
                    setContextMenu(null);
                    connectProfile(profile);
                  }}
                >
                  <Link size={13} />
                  <span>Connect</span>
                </Button>

                <Button
                  className="action-menu-item"
                  onPress={() => {
                    setContextMenu(null);
                    handleEditProfileClick(profile);
                  }}
                >
                  <Pencil size={13} />
                  <span>Edit Settings</span>
                </Button>

                {profile.groupId && (
                  <Button
                    className="action-menu-item"
                    onPress={() => {
                      setContextMenu(null);
                      void handleMoveToGroup(profile.id, null);
                    }}
                  >
                    <FolderMinus size={13} />
                    <span>Remove from Group</span>
                  </Button>
                )}

                {/* Listing groups in context menu */}
                {groups.length > 0 && (
                  <>
                    <div style={{ height: "1px", background: "var(--border-color)", margin: "4px 0" }} />
                    <div style={{ fontSize: "10px", fontWeight: 600, color: "var(--text-muted)", padding: "4px 8px 2px 8px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                      Move to Group
                    </div>
                    {groups.map((group) => {
                      if (group.id === profile.groupId) return null;
                      const GroupIconComp = getProfileIcon(group.icon, Folder);
                      return (
                        <Button
                          key={group.id}
                          className="action-menu-item"
                          onPress={() => {
                            setContextMenu(null);
                            void handleMoveToGroup(profile.id, group.id);
                          }}
                        >
                          <div style={{
                            width: "20px",
                            height: "20px",
                            borderRadius: "4px",
                            backgroundColor: group.color || "#161b22",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: "#fff",
                            flexShrink: 0,
                            boxShadow: "0 2px 6px rgba(0,0,0,0.2)"
                          }}>
                            <GroupIconComp size={11} style={{ strokeWidth: 2.5 }} />
                          </div>
                          <span>{group.name}</span>
                        </Button>
                      );
                    })}
                  </>
                )}

                <div style={{ height: "1px", background: "var(--border-color)", margin: "4px 0" }} />

                <Button
                  className="action-menu-item"
                  style={{ color: "var(--error-color)" }}
                  onPress={() => {
                    setConfirmDelete(true);
                  }}
                >
                  <Trash2 size={13} />
                  <span>Delete Connection</span>
                </Button>
              </div>
            );
          })()}
        </div>
      )}

      <DialogTrigger isOpen={Boolean(verification)} onOpenChange={(open) => !open && setVerification(undefined)}>
        <span />
        <Modal isDismissable>
          <Dialog role="alertdialog" className="dialog">
            <Heading slot="title">New host</Heading>
            <p>Verify this fingerprint with your server administrator before continuing.</p>
            <code>{verification?.fingerprint}</code>
            <div className="dialog-actions">
              <Button slot="close">Cancel</Button>
              <Button onPress={() => pendingInput && void runConnection({ ...pendingInput, trustUnknownHost: true })} isDisabled={connecting || testing}>Trust and connect</Button>
            </div>
          </Dialog>
        </Modal>
      </DialogTrigger>

      <DialogTrigger isOpen={prompts.length > 0} onOpenChange={(open) => !open && setPrompts([])}>
        <span />
        <Modal isDismissable>
          <Dialog className="dialog">
            <Heading slot="title">Server authentication</Heading>
            <p>These questions came directly from the SSH server.</p>
            {prompts.map((prompt, index) => (
              <TextField key={`${prompt.prompt}-${index}`} value={answers[index]} onChange={(value) => setAnswers((current) => current.map((answer, item) => item === index ? value : answer))} type={prompt.echo ? "text" : "password"}>
                <Label>{prompt.prompt}</Label><Input autoFocus={index === 0} />
              </TextField>
            ))}
            <div className="dialog-actions">
              <Button slot="close">Cancel</Button>
              <Button onPress={() => pendingInput && void runConnection({ ...pendingInput, answers })} isDisabled={connecting || testing}>Continue</Button>
            </div>
          </Dialog>
        </Modal>
      </DialogTrigger>

      <GlobalSettingsDialog
        open={showSettingsModal}
        unsafeStorageConfirmOpen={showUnsafeStorageConfirm}
        credentialStorage={credentialStorage}
        showHiddenFiles={showHiddenFiles}
        confirmBeforeDelete={confirmBeforeDelete}
        defaultViewMode={defaultViewMode}
        onClose={() => setShowSettingsModal(false)}
        onUnsafeStorageConfirmOpenChange={setShowUnsafeStorageConfirm}
        onCredentialStorageChange={(storage) => { void handleCredentialStorage(storage); }}
        onShowHiddenFilesChange={(value) => { void handleSaveShowHiddenFiles(value); }}
        onConfirmBeforeDeleteChange={(value) => { void handleSaveConfirmBeforeDelete(value); }}
        onDefaultViewModeChange={(value) => { void handleSaveDefaultViewMode(value); }}
      />
    </main>
  );
}

export default App;
