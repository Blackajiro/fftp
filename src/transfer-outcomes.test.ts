import { describe, expect, it } from "vitest";
import { completedKeys } from "./transfer-outcomes";

describe("completedKeys", () => {
  it("returns only sources whose transfer completed", () => {
    const results: PromiseSettledResult<void>[] = [
      { status: "fulfilled", value: undefined },
      { status: "rejected", reason: new Error("network") },
      { status: "fulfilled", value: undefined }
    ];
    expect(completedKeys(["first", "second", "third"], results, (item) => item)).toEqual(new Set(["first", "third"]));
  });
});
