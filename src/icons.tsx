import { Server, Terminal, Database, Globe, Cloud, HardDrive, Cpu, Hash, Folder, type LucideIcon } from "lucide-react";

export const PROFILE_ICONS = [
  { name: "folder", label: "Folder", component: Folder },
  { name: "server", label: "Server", component: Server },
  { name: "terminal", label: "Terminal", component: Terminal },
  { name: "database", label: "Database", component: Database },
  { name: "globe", label: "Globe", component: Globe },
  { name: "cloud", label: "Cloud", component: Cloud },
  { name: "harddrive", label: "Drive", component: HardDrive },
  { name: "cpu", label: "CPU", component: Cpu },
  { name: "hash", label: "Hash", component: Hash }
];

export const PROFILE_COLORS = [
  { name: "Default", value: "#161b22" },
  { name: "Blue", value: "#3b82f6" },
  { name: "Green", value: "#10b981" },
  { name: "Purple", value: "#8b5cf6" },
  { name: "Orange", value: "#f97316" },
  { name: "Teal", value: "#14b8a6" },
  { name: "Red", value: "#ef4444" },
  { name: "Pink", value: "#ec4899" }
];

export function getProfileIcon(name?: string, fallback: LucideIcon = Server) {
  const found = PROFILE_ICONS.find((i) => i.name === name);
  return found ? found.component : fallback;
}
