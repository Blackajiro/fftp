import { useState } from "react";
import { DndContext, DragOverlay, PointerSensor, pointerWithin, useSensor, useSensors, type DragEndEvent, type DragOverEvent, type DragStartEvent } from "@dnd-kit/core";
import { Button, Dialog, DialogTrigger, Popover } from "react-aria-components";
import { ChevronDown, ChevronRight, Folder, FolderPlus, Link, Pencil, Plus, Server, Settings, Sidebar, Unplug } from "lucide-react";
import { getProfileIcon } from "../icons";
import type { ConnectionGroup, ConnectionProfile } from "../types";
import { SidebarDndItem, SidebarDropZone } from "./sidebar-dnd";

type ActiveConnection = { id: string; profile: ConnectionProfile };
type SidebarItem = { type: "profile" | "group"; id: string };

interface ProfileSidebarProps {
  profiles: ConnectionProfile[];
  groups: ConnectionGroup[];
  activeConnections: ActiveConnection[];
  selectedProfileId: string | null;
  selectedGroupId: string | null;
  currentConnectionId: string | null;
  editMode: boolean;
  collapsed: boolean;
  expandedGroupIds: string[];
  onClearSelection: () => void;
  onSelectGroup: (id: string) => void;
  onSelectProfile: (profile: ConnectionProfile) => void;
  onConnectProfile: (profile: ConnectionProfile) => void;
  onEditProfile: (profile: ConnectionProfile) => void;
  onDisconnect: (connectionId: string) => void;
  onToggleGroup: (groupId: string) => void;
  onProfileContextMenu: (event: React.MouseEvent, profileId: string) => void;
  onGroupContextMenu: (event: React.MouseEvent, groupId: string) => void;
  onMoveProfile: (profileId: string, groupId: string | null) => void;
  onReorderProfiles: (draggedId: string, targetId: string) => void;
  onReorderGroups: (draggedId: string, targetId: string) => void;
  onNewConnection: () => void;
  onNewGroup: () => void;
  onOpenSettings: () => void;
  onCollapsedChange: (collapsed: boolean) => void;
}

const parseItem = (id: string): SidebarItem | null => {
  const [type, value] = id.split(":", 2);
  return type === "profile" || type === "group" ? { type, id: value } : null;
};

export function ProfileSidebar(props: ProfileSidebarProps) {
  const [dragState, setDragState] = useState<SidebarItem | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [dragOverGroupId, setDragOverGroupId] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const clearDrag = () => {
    setDragState(null);
    setDragOverId(null);
    setDragOverGroupId(null);
  };

  const handleDragStart = ({ active }: DragStartEvent) => {
    const item = parseItem(String(active.id));
    if (item) setDragState(item);
  };

  const handleDragOver = ({ active, over }: DragOverEvent) => {
    const dragged = parseItem(String(active.id));
    const item = over ? parseItem(String(over.id)) : null;
    if (dragged?.type === "profile" && item?.type === "group") {
      setDragOverGroupId(item.id);
      setDragOverId(null);
    } else {
      setDragOverGroupId(null);
      setDragOverId(item?.id ?? null);
    }
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const dragged = parseItem(String(active.id));
    const target = over ? parseItem(String(over.id)) : null;
    if (dragged?.type === "profile") {
      if (target?.type === "profile" && target.id !== dragged.id) props.onReorderProfiles(dragged.id, target.id);
      else if (target?.type === "group") props.onMoveProfile(dragged.id, target.id);
      else if (over?.id === "top-level") props.onMoveProfile(dragged.id, null);
    } else if (dragged?.type === "group" && target?.type === "group" && target.id !== dragged.id) {
      props.onReorderGroups(dragged.id, target.id);
    }
    clearDrag();
  };

  const draggedItem = dragState?.type === "profile"
    ? props.profiles.find((profile) => profile.id === dragState.id)
    : props.groups.find((group) => group.id === dragState?.id);

  const renderProfile = (profile: ConnectionProfile, nested = false) => {
    const active = props.activeConnections.find((connection) => connection.profile.id === profile.id);
    const selected = props.selectedProfileId === profile.id && (active ? props.currentConnectionId === active.id && !props.editMode : props.currentConnectionId === null) && props.selectedGroupId === null;
    const editing = props.selectedProfileId === profile.id && props.editMode && props.selectedGroupId === null;
    const Icon = getProfileIcon(profile.icon);
    return (
      <SidebarDndItem
        key={profile.id}
        className={`sidebar-item ${selected || editing ? "active" : ""} ${dragOverId === profile.id ? "drag-over-item" : ""}`}
        itemId={`profile:${profile.id}`}
        onContextMenu={(event) => props.onProfileContextMenu(event, profile.id)}
        onClick={(event) => { event.stopPropagation(); props.onSelectProfile(profile); }}
        onDoubleClick={() => { props.onSelectProfile(profile); if (!active) props.onConnectProfile(profile); }}
        style={{ cursor: "default", display: "flex", justifyContent: props.collapsed && !nested ? "center" : "space-between", alignItems: "center", padding: props.collapsed && !nested ? "12px 0" : undefined }}
      >
        {props.collapsed && !nested ? (
          <div className="sidebar-item-narrow-content">
            <div style={{ position: "relative", display: "flex", alignItems: "center", flexShrink: 0 }}>
              <div className="sidebar-item-icon-container collapsed" style={{ backgroundColor: profile.color || "#161b22" }}><Icon size={14} style={{ color: "#fff" }} /></div>
              {active && <span className="sidebar-item-badge-dot" />}
            </div>
          </div>
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
              <div style={{ position: "relative", display: "flex", alignItems: "center", flexShrink: 0 }}>
                <div className="sidebar-item-icon-container" style={{ backgroundColor: profile.color || "#161b22" }}><Icon size={12} style={{ color: "#fff" }} /></div>
                {active && <span className="sidebar-item-badge" />}
              </div>
              <span style={{ display: "flex", flexDirection: "column", minWidth: 0, gap: "2px" }}>
                <strong>{profile.name}</strong>
                <small>{profile.username ? `${profile.username}@` : ""}{profile.host}</small>
              </span>
            </div>
            <div className="sidebar-item-actions">
              {active && <Button aria-label="Disconnect" className="sidebar-action-btn" style={{ color: "var(--error-color)" }} onClick={(event) => { event.stopPropagation(); props.onDisconnect(active.id); }}><Unplug size={12} /></Button>}
              {active && !editing && <Button aria-label="Edit connection settings" className="sidebar-action-btn" onClick={(event) => { event.stopPropagation(); props.onEditProfile(profile); }}><Pencil size={12} /></Button>}
            </div>
          </>
        )}
      </SidebarDndItem>
    );
  };

  return (
    <aside className={`sidebar-pane ${props.collapsed ? "collapsed" : ""}`}>
      <div className="sidebar-header" data-tauri-drag-region style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", padding: "0 12px" }}>
        {!props.collapsed && <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <DialogTrigger>
            <Button aria-label="Add new" className="sidebar-toggle-btn" style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}><Plus size={14} /></Button>
            <Popover placement="bottom end" className="action-menu-popover">
              <Dialog style={{ width: "100%", padding: 0, border: 0, outline: "none", background: "transparent", minWidth: "auto", boxShadow: "none" }}>
                {({ close }) => <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                  <Button className="action-menu-item" onPress={() => { props.onNewConnection(); close(); }}><Link size={14} /><span>New Connection</span></Button>
                  <Button className="action-menu-item" onPress={() => { props.onNewGroup(); close(); }}><FolderPlus size={14} /><span>New Group</span></Button>
                </div>}
              </Dialog>
            </Popover>
          </DialogTrigger>
          <Button aria-label="Settings" onPress={props.onOpenSettings} className="sidebar-toggle-btn" style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}><Settings size={14} /></Button>
          <Button aria-label="Collapse sidebar" onPress={() => props.onCollapsedChange(true)} className="sidebar-toggle-btn" style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}><Sidebar size={14} /></Button>
        </div>}
      </div>
      <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd} onDragCancel={clearDrag}>
        <SidebarDropZone dropId="top-level" className="sidebar-list" onClick={props.onClearSelection}>
          {props.groups.map((group) => {
            const expanded = props.expandedGroupIds.includes(group.id);
            const groupProfiles = props.profiles.filter((profile) => profile.groupId === group.id);
            const GroupIcon = getProfileIcon(group.icon, Folder);
            return <div key={group.id} className="sidebar-group-container">
              <SidebarDndItem
                className={`sidebar-item sidebar-group-row ${props.selectedGroupId === group.id ? "active" : ""} ${dragOverId === group.id && dragState?.type === "group" ? "drag-over-group" : ""} ${dragOverGroupId === group.id ? "drag-over-group-drop" : ""}`}
                itemId={`group:${group.id}`}
                onClick={(event) => { event.stopPropagation(); props.onSelectGroup(group.id); }}
                onDoubleClick={() => props.onToggleGroup(group.id)}
                onContextMenu={(event) => props.onGroupContextMenu(event, group.id)}
                style={{ padding: props.collapsed ? "12px 0" : undefined, cursor: "default" }}
              >
                {props.collapsed ? <div className="sidebar-item-narrow-content"><div className="sidebar-item-icon-container" style={{ backgroundColor: group.color || "#161b22" }}><GroupIcon size={14} style={{ color: "#fff" }} /></div></div> :
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flex: 1 }}>
                    <Button className="sidebar-chevron-btn" isDisabled={groupProfiles.length === 0} onClick={(event) => { event.stopPropagation(); props.onToggleGroup(group.id); }}>{expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</Button>
                    <div className="sidebar-item-icon-container" style={{ backgroundColor: group.color || "#161b22", flexShrink: 0 }}><GroupIcon size={12} style={{ color: "#fff" }} /></div>
                    <span style={{ display: "flex", flexDirection: "column", minWidth: 0, gap: "2px" }}><strong>{group.name}</strong><small>{groupProfiles.length} {groupProfiles.length === 1 ? "connection" : "connections"}</small></span>
                  </div>}
              </SidebarDndItem>
              {!props.collapsed && expanded && <div className="sidebar-group-children" style={{ paddingLeft: "16px" }}>{groupProfiles.map((profile) => renderProfile(profile, true))}</div>}
            </div>;
          })}
          {props.profiles.filter((profile) => !profile.groupId).map((profile) => renderProfile(profile))}
        </SidebarDropZone>
        <DragOverlay dropAnimation={null}>
          {draggedItem && <div className="sidebar-drag-preview">{(() => { const Icon = getProfileIcon(draggedItem.icon, dragState?.type === "group" ? Folder : Server); return <Icon size={14} />; })()}<span>{draggedItem.name}</span></div>}
        </DragOverlay>
      </DndContext>
      {props.collapsed && <div className="sidebar-footer" style={{ alignItems: "center" }}>
        <Button aria-label="Settings" onPress={props.onOpenSettings} className="sidebar-toggle-btn" style={{ marginBottom: "8px", display: "flex", alignItems: "center", justifyContent: "center" }}><Settings size={16} /></Button>
        <Button aria-label="Expand sidebar" onPress={() => props.onCollapsedChange(false)} className="sidebar-toggle-btn" style={{ display: "flex", alignItems: "center", justifyContent: "center" }}><Sidebar size={16} /></Button>
      </div>}
    </aside>
  );
}
