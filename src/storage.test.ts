import { describe, expect, it } from "vitest";
import { importedProfilesSchema } from "./storage";

const validProfile = {
  id: "f21ab577-9d8d-4f27-8af3-fc44f16502f3",
  name: "Example",
  host: "example.test",
  port: 22,
  username: "fftp",
  authMethod: "automatic"
};

describe("connection import", () => {
  it("accepts profiles without credentials", () => {
    expect(importedProfilesSchema.parse([validProfile])).toEqual([validProfile]);
  });

  it("rejects embedded secrets", () => {
    expect(() => importedProfilesSchema.parse([{ ...validProfile, secret: "never-exported" }])).toThrow();
  });
});
