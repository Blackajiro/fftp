export type AuthMethod = "automatic" | "password" | "key";
export type ConflictStrategy = "replace" | "keepBoth" | "skip";
export type DownloadConflictStrategy = "replace" | "keepBoth";
export type CredentialStorage = "keychain" | "local";

export interface ConnectionGroup {
  id: string;
  name: string;
  color: string;
  icon?: string;
}

export interface ConnectionProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authMethod: AuthMethod;
  identityFile?: string;
  fromSshConfig?: boolean;
  icon?: string;
  color?: string;
  groupId?: string;
}

export interface ConnectInput {
  profile: ConnectionProfile;
  secret?: string;
  answers: string[];
  rememberSecret: boolean;
  trustUnknownHost: boolean;
  useKeychain?: boolean;
}

export type ConnectResult =
  | { status: "connected"; connectionId: string; homeToken: string }
  | { status: "hostVerificationRequired"; host: string; fingerprint: string }
  | { status: "authenticationRequired"; prompts: AuthPrompt[] };

export interface AuthPrompt {
  prompt: string;
  echo: boolean;
}

export interface RemoteEntry {
  token: string;
  name: string;
  kind: "file" | "directory" | "symlink" | "other";
  size: number;
  modified?: number;
  permissions?: number;
}

export interface DirectoryListing {
  token: string;
  displayPath: string;
  parentToken?: string;
  entries: RemoteEntry[];
}

export interface LocalEntry {
  name: string;
  path: string;
  kind: "file" | "directory";
  size: number;
  modified: number;
}

export interface ConflictItem {
  localPath: string;
  remotePath: string;
  fileName: string;
}

export interface TransferQueueItem {
  id: string;
  fileName: string;
  localPath: string;
  remotePath: string;
  kind: "upload" | "download";
  status: "pending" | "transferring" | "paused" | "completed" | "failed";
  size: number;
  bytesWritten: number;
  speed: number;
  error?: string;
}

export interface TransferEvent {
  connectionId: string;
  transferId: string;
  fileName?: string;
  totalBytes?: number;
  kind?: "upload" | "download";
  bytesWritten?: number;
  speed?: number;
}

export type TransferOutcome = "completed" | "skipped" | "failed" | "cancelled";
