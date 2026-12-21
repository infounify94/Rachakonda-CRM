import { describe, expect, it } from "vitest";
import {
  buildLeadScopeWhere,
  hasPermission,
  type AuthenticatedActor,
} from "@/server/auth/rbac";

describe("RBAC & Data Isolation", () => {
  it("enforces TELECALLER lead isolation to assignedAgentId only", () => {
    const telecaller: AuthenticatedActor = {
      id: "agent-1",
      sessionId: "sess-1",
      name: "Agent One",
      email: "agent1@example.com",
      role: "TELECALLER",
      mustChangePassword: false,
      teamIds: ["team-1"],
      ledTeamIds: [],
    };

    expect(buildLeadScopeWhere(telecaller)).toEqual({ assignedAgentId: "agent-1" });
    expect(hasPermission("TELECALLER", "users:manage")).toBe(false);
    expect(hasPermission("TELECALLER", "leads:import")).toBe(false);
    expect(hasPermission("TELECALLER", "leads:export")).toBe(false);
    expect(hasPermission("TELECALLER", "calls:execute")).toBe(true);
  });

  it("masks phones for MARKETING and AUDITOR roles", () => {
    expect(hasPermission("MARKETING", "leads:unmasked_phone")).toBe(false);
    expect(hasPermission("AUDITOR", "leads:unmasked_phone")).toBe(false);
    expect(hasPermission("ADMIN", "leads:unmasked_phone")).toBe(true);
  });
});
