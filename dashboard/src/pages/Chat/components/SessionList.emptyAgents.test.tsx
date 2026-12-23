import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../Experts/components/EditAgentDrawer", () => ({
  default: () => null,
}));
vi.mock("../../Experts/components/TeamDrawer", () => ({
  default: () => null,
}));
vi.mock("../../Experts/components/CreateFromExpertDrawer", () => ({
  default: () => null,
}));
vi.mock("../../Settings/AdvancedSettings/BridgeSettings", () => ({
  default: () => null,
}));
import { octopThreadsApi } from "../../../api/modules/octopThreads";
import SessionList from "./SessionList";

const viewer = vi.hoisted(() => ({ role: "user", permissions: ["experts"] }));
vi.mock("../../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => viewer,
}));

function renderList(props: { unreadyExperts?: number } = {}) {
  render(
    <MemoryRouter>
      <SessionList
        agents={[]}
        unreadyExperts={props.unreadyExperts}
        sessions={[]}
        activeId={null}
        activeAgentId={null}
        hasMore={false}
        loadingMore={false}
        onLoadMore={() => undefined}
        onFetchAllSessions={() => undefined}
        onSelect={() => undefined}
        onAgentSelect={() => undefined}
        onNewChat={() => undefined}
        onDelete={() => undefined}
        onRename={() => undefined}
        onPin={() => undefined}
        onFork={() => undefined}
      />
    </MemoryRouter>,
  );
}

/**
 * The history rail lists only experts that can chat, so an empty list means
 * either "no experts" or "none running". Telling someone with a half-configured
 * expert to "create your first AI expert" hides the one they already have.
 */
describe("SessionList empty experts", () => {
  beforeEach(() => {
    viewer.permissions = ["experts"];
    vi.spyOn(octopThreadsApi, "list").mockResolvedValue([]);
  });

  it.each([0, 1])(
    "hides management shortcuts without grants (unready=%i)",
    (unreadyExperts) => {
      viewer.permissions = [];
      renderList({ unreadyExperts });
      expect(screen.queryByRole("tab")).toBeNull();
      expect(screen.queryByText("创建专家")).toBeNull();
      expect(screen.queryByText("chat.createExpert")).toBeNull();
      expect(screen.queryByText("chat.goToExperts")).toBeNull();
      expect(screen.getByText("chat.noAssignedExperts")).toBeInTheDocument();
    },
  );

  it("invites a first expert when the user owns none", () => {
    renderList();

    expect(screen.getByText("chat.noAgentsHint")).toBeInTheDocument();
    expect(screen.getByText("chat.createExpert")).toBeInTheDocument();
    expect(screen.queryByText("chat.noChattableAgentsHint")).toBeNull();
  });

  it("points at the experts page when they own one that cannot chat", () => {
    renderList({ unreadyExperts: 1 });

    expect(screen.getByText("chat.noChattableAgentsHint")).toBeInTheDocument();
    expect(screen.getByText("chat.goToExperts")).toBeInTheDocument();
    expect(screen.queryByText("chat.noAgentsHint")).toBeNull();
  });
});
