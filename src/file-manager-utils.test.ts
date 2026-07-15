import { describe, expect, it } from "vitest";
import { formatPermissions, resolveDownloadConflict } from "./file-manager-utils";

describe("file manager utilities", () => {
  it("formats the nine rwx permission bits", () => {
    expect(formatPermissions(0o755)).toBe("rwxr-xr-x");
    expect(formatPermissions(0o640)).toBe("rw-r-----");
    expect(formatPermissions(undefined)).toBe("—");
  });

  it("applies a download decision only to the active conflict or to all", () => {
    const candidates = [{ remoteToken: "first", conflict: true }, { remoteToken: "second", conflict: true }];
    expect(resolveDownloadConflict(candidates, {}, "skip", false)).toEqual({ first: "skip" });
    expect(resolveDownloadConflict(candidates, {}, "keepBoth", true)).toEqual({ first: "keepBoth", second: "keepBoth" });
  });
});
