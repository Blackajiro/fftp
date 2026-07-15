import { invoke } from "@tauri-apps/api/core";
import type { ConflictStrategy, DownloadConflictStrategy, ConnectInput, ConnectResult, ConnectionProfile, DirectoryListing, LocalEntry, ConflictItem } from "./types";

export const backend = {
  connect: (input: ConnectInput) => invoke<ConnectResult>("connect", { input }),
  importSshConfig: () => invoke<ConnectionProfile[]>("import_ssh_config"),
  disconnect: (connectionId: string) => invoke<void>("disconnect", { connectionId }),
  listDirectory: (connectionId: string, token: string) =>
    invoke<DirectoryListing>("list_directory", { connectionId, token }),
  listDirectoryPath: (connectionId: string, path: string) =>
    invoke<DirectoryListing>("list_directory_path", { connectionId, path }),
  terminalOpen: (connectionId: string, columns: number, rows: number) =>
    invoke<void>("terminal_open", { connectionId, columns, rows }),
  terminalRead: (connectionId: string) => invoke<number[]>("terminal_read", { connectionId }),
  terminalWrite: (connectionId: string, data: number[]) =>
    invoke<void>("terminal_write", { connectionId, data }),
  terminalResize: (connectionId: string, columns: number, rows: number) =>
    invoke<void>("terminal_resize", { connectionId, columns, rows }),
  terminalOpenDirectory: (connectionId: string, token: string) =>
    invoke<void>("terminal_open_directory", { connectionId, token }),
  createDirectory: (connectionId: string, parentToken: string, name: string) =>
    invoke<void>("create_directory", { connectionId, parentToken, name }),
  createFile: (connectionId: string, parentToken: string, name: string) =>
    invoke<void>("create_file", { connectionId, parentToken, name }),
  renameEntry: (connectionId: string, token: string, newName: string) =>
    invoke<void>("rename_entry", { connectionId, token, newName }),
  deleteEntry: (connectionId: string, token: string, isDirectory: boolean) =>
    invoke<void>("delete_entry", { connectionId, token, isDirectory }),
  uploadFile: (connectionId: string, localPath: string, destinationToken: string, conflictStrategy: ConflictStrategy, transferId: string) =>
    invoke<void>("upload_file", { connectionId, localPath, destinationToken, conflictStrategy, transferId }),
  checkRemoteConflicts: (connectionId: string, destinationToken: string, localPaths: string[]) =>
    invoke<ConflictItem[]>("check_remote_conflicts", { connectionId, destinationToken, localPaths }),
  downloadFile: (connectionId: string, remoteToken: string, localPath: string, conflictStrategy: DownloadConflictStrategy, transferId: string) =>
    invoke<string>("download_file", { connectionId, remoteToken, localPath, conflictStrategy, transferId }),
  setRemotePermissions: (connectionId: string, token: string, mode: number) =>
    invoke<void>("set_remote_permissions", { connectionId, token, mode }),
  pauseAllTransfers: (paused: boolean) =>
    invoke<void>("pause_all_transfers", { paused }),
  cancelTransfer: (transferId: string) =>
    invoke<void>("cancel_transfer", { transferId }),
  cancelAllTransfers: () =>
    invoke<void>("cancel_all_transfers"),
  getSavedPassword: (profileId: string) =>
    invoke<string>("get_saved_password", { profileId }),
  savePassword: (profileId: string, secret: string) =>
    invoke<void>("save_password", { profileId, secret }),
  localGetHomeDir: () =>
    invoke<string>("local_get_home_dir"),
  localListDirectory: (path: string) =>
    invoke<LocalEntry[]>("local_list_directory", { path }),
  localPathExists: (path: string) =>
    invoke<boolean>("local_path_exists", { path }),
  localCreateDirectory: (parent: string, name: string) =>
    invoke<void>("local_create_directory", { parent, name }),
  localCreateFile: (parent: string, name: string) =>
    invoke<void>("local_create_file", { parent, name }),
  localRenameEntry: (path: string, newName: string) =>
    invoke<void>("local_rename_entry", { path, newName }),
  localDeleteEntry: (path: string, isDirectory: boolean) =>
    invoke<void>("local_delete_entry", { path, isDirectory }),
  exportConnectionsFile: (path: string, content: string) =>
    invoke<void>("export_connections_file", { path, content }),
  importConnectionsFile: (path: string) =>
    invoke<string>("import_connections_file", { path }),
  localMoveEntry: (path: string, destinationDirectory: string) =>
    invoke<void>("local_move_entry", { path, destinationDirectory }),
  localCopyEntry: (path: string, destinationDirectory: string, isDirectory: boolean) =>
    invoke<void>("local_copy_entry", { path, destinationDirectory, isDirectory }),
  moveRemoteEntry: (connectionId: string, token: string, destinationDirectoryToken: string) =>
    invoke<void>("move_remote_entry", { connectionId, token, destinationDirectoryToken }),
  copyRemoteEntry: (connectionId: string, token: string, destinationDirectoryToken: string) =>
    invoke<void>("copy_remote_entry", { connectionId, token, destinationDirectoryToken })
};
