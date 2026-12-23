import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCvmOpsExpert } from "./useCvmOpsExpert";
import { useOpsEngineer } from "../pages/Control/Terminal/useOpsEngineer";

const mocks = vi.hoisted(() => ({
  grants: ["terminal", "cloud"],
  agents: [] as Array<{ agent_id: string; template_name: string }>,
  refresh: vi.fn(),
  createTerminal: vi.fn().mockResolvedValue({ agent_id: "terminal1" }),
  createCloud: vi.fn().mockResolvedValue({ agent_id: "cloud1" }),
}));
vi.mock("./useCurrentUser", () => ({
  useCurrentUser: () => ({ role: "user", permissions: mocks.grants }),
}));
vi.mock("../context/AgentContext", () => ({
  useAgent: () => ({
    agents: mocks.agents,
    loading: false,
    refresh: mocks.refresh,
  }),
}));
vi.mock("../api/modules/terminalAi", () => ({
  OPS_ENGINEER_EXPERT_ID: "ops-engineer",
  terminalAiApi: { createOpsEngineer: mocks.createTerminal },
}));
vi.mock("../api/modules/knowledgeBases", () => ({
  knowledgeBasesApi: { list: async () => [] },
}));
vi.mock("../api/request", () => ({ request: mocks.createCloud }));

function useOps() {
  const terminal = useOpsEngineer(true);
  const cloud = useCvmOpsExpert(true);
  return { terminal: terminal.agent?.agent_id, cloud: cloud.agentId };
}

describe("automatic operations experts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.grants = ["terminal", "cloud"];
    mocks.agents = [];
  });
  it("does not provision agents from workbench access alone", async () => {
    const { rerender, result } = renderHook(useOps);
    expect(mocks.createTerminal).not.toHaveBeenCalled();
    expect(mocks.createCloud).not.toHaveBeenCalled();
    mocks.grants.push("experts");
    rerender();
    await waitFor(() =>
      expect(result.current).toEqual({
        terminal: "terminal1",
        cloud: "cloud1",
      }),
    );
    expect(mocks.createTerminal).toHaveBeenCalledOnce();
    expect(mocks.createCloud).toHaveBeenCalledOnce();
  });
  it("keeps existing experts usable without a creation grant", () => {
    mocks.agents = [
      { agent_id: "shared1", template_name: "ops-engineer" },
      { agent_id: "shared2", template_name: "tencent-cvm-ops" },
    ];
    const { result } = renderHook(useOps);
    expect(result.current).toEqual({ terminal: "shared1", cloud: "shared2" });
    expect(mocks.createTerminal).not.toHaveBeenCalled();
    expect(mocks.createCloud).not.toHaveBeenCalled();
  });
});
