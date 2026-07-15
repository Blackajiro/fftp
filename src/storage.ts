import { Store } from "@tauri-apps/plugin-store";
import { z } from "zod";
import type { ConnectionGroup, ConnectionProfile, CredentialStorage } from "./types";

const authMethod = z.enum(["automatic", "password", "key"]);
const profile = z.object({
  id: z.string().uuid(),
  name: z.string(),
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  username: z.string(),
  authMethod,
  identityFile: z.string().optional(),
  fromSshConfig: z.boolean().optional(),
  icon: z.string().optional(),
  color: z.string().optional(),
  groupId: z.string().uuid().optional()
}).strict();

const group = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  color: z.string(),
  icon: z.string().optional()
}).strict();

const viewMode = z.enum(["file", "split", "terminal", "local"]);

export const importedProfilesSchema = z.array(profile);

export interface ProfileState {
  profiles: ConnectionProfile[];
  groups: ConnectionGroup[];
  credentialStorage: CredentialStorage;
  showHiddenFiles: boolean;
  confirmBeforeDelete: boolean;
  defaultViewMode: z.infer<typeof viewMode>;
}

const profileState = z.object({
  profiles: importedProfilesSchema.default([]),
  groups: z.array(group).default([]),
  credentialStorage: z.enum(["keychain", "local"]).default("keychain"),
  showHiddenFiles: z.boolean().default(true),
  confirmBeforeDelete: z.boolean().default(true),
  defaultViewMode: viewMode.default("terminal")
});

const emptyProfileState: ProfileState = {
  profiles: [],
  groups: [],
  credentialStorage: "keychain",
  showHiddenFiles: true,
  confirmBeforeDelete: true,
  defaultViewMode: "terminal"
};

async function profileStore() {
  return Store.load("profiles.json");
}

export async function loadProfileState(): Promise<ProfileState> {
  const store = await profileStore();
  const raw = {
    profiles: await store.get("profiles"),
    groups: await store.get("groups"),
    credentialStorage: await store.get("credentialStorage"),
    // Legacy value is deliberately not trusted as a credential; it only selects the safer default.
    useKeychain: await store.get("useKeychain"),
    showHiddenFiles: await store.get("showHiddenFiles"),
    confirmBeforeDelete: await store.get("confirmBeforeDelete"),
    defaultViewMode: await store.get("defaultViewMode")
  };
  const legacyProfiles = Array.isArray(raw.profiles)
    ? raw.profiles.map((value) => {
        if (!value || typeof value !== "object") return value;
        const { secret: _secret, ...profileWithoutSecret } = value as Record<string, unknown>;
        return profileWithoutSecret;
      })
    : raw.profiles;
  const candidate = {
    ...raw,
    profiles: legacyProfiles,
    credentialStorage: raw.credentialStorage ?? (raw.useKeychain === false ? "local" : "keychain")
  };
  const parsed = profileState.safeParse(candidate);
  if (parsed.success) return parsed.data;
  return emptyProfileState;
}

export async function saveProfileState(state: ProfileState) {
  const checked = profileState.parse(state);
  const store = await profileStore();
  await Promise.all([
    store.set("profiles", checked.profiles),
    store.set("groups", checked.groups),
    store.set("credentialStorage", checked.credentialStorage),
    store.set("showHiddenFiles", checked.showHiddenFiles),
    store.set("confirmBeforeDelete", checked.confirmBeforeDelete),
    store.set("defaultViewMode", checked.defaultViewMode),
    store.delete("useKeychain")
  ]);
  await store.save();
}

async function credentialStore() {
  return Store.load("credentials.json");
}

export async function getLocalPassword(profileId: string) {
  const value = await (await credentialStore()).get<unknown>(profileId);
  return typeof value === "string" ? value : "";
}

export async function saveLocalPassword(profileId: string, password: string) {
  const store = await credentialStore();
  if (password) await store.set(profileId, password);
  else await store.delete(profileId);
  await store.save();
}
