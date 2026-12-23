import { lazy, Suspense, useCallback, useRef, useState } from "react";
import type { OctopAgent } from "../../../context/AgentContext";
import { useCurrentUser } from "../../../hooks/useCurrentUser";
import { navAllowed } from "../../../utils/permissions";
import {
  CHAT_NAV_SCOPES,
  initialChatNavScope,
  matchesChatNavScope,
  type ChatNavScope,
} from "../utils/chatNavScope";

const ChatNavDrawers = lazy(() =>
  import("./ChatNavDrawers").then((mod) => ({
    default: mod.ChatNavDrawers,
  })),
);

/** Right-hand create drawers for the chat nav. No route change. */
export function useChatNavDrawers(
  agents: OctopAgent[],
  activeAgentId: string | null | undefined,
) {
  const user = useCurrentUser();
  const canManageExperts = navAllowed(user, "experts");
  const canManageBridge = navAllowed(user, "bridge");
  const [selected, select] = useState<ChatNavScope>(() =>
    initialChatNavScope(
      agents.find((agent) => agent.agent_id === activeAgentId),
    ),
  );
  const [drawer, setDrawer] = useState<ChatNavScope | null>(null);
  const close = useCallback(() => setDrawer(null), []);
  // Shared teams remain available for chat without granting management.
  const scopes = CHAT_NAV_SCOPES.filter((scope) => {
    if (scope === "cloud") return canManageBridge;
    if (scope === "teams")
      return (
        canManageExperts || agents.some((a) => matchesChatNavScope(a, "teams"))
      );
    return true;
  });
  const navScope = scopes.includes(selected) ? selected : "experts";
  const canCreate = (scope: ChatNavScope) =>
    scope === "cloud" ? canManageBridge : canManageExperts;
  return {
    navScope,
    select,
    scopes,
    canManageExperts,
    onCreate: canCreate(navScope) ? () => setDrawer(navScope) : undefined,
    scope: drawer && canCreate(drawer) ? drawer : null,
    close,
  };
}

/** Loads the create drawers the first time one opens, then keeps them mounted. */
export function ChatNavDrawerHost({
  scope,
  onClose,
}: {
  scope: ChatNavScope | null;
  onClose: () => void;
}) {
  const mounted = useRef(false);
  if (scope) mounted.current = true;
  if (!mounted.current) return null;
  return (
    <Suspense fallback={null}>
      <ChatNavDrawers scope={scope} onClose={onClose} />
    </Suspense>
  );
}
