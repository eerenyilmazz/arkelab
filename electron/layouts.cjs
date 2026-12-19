// @ts-check
// Compatibility entry point: the rules live in domain/workspace-layout.cjs and the use case in
// application/layout-service.cjs. Existing importers keep these names.
const { SHARED_WORKSPACE_LAYOUT_KEYS, LOCAL_WORKSPACE_LAYOUT_KEYS, assertSharedWorkspaceValues, preserveLocalTerminalLayout } = require("./domain/workspace-layout.cjs");

module.exports = { SHARED_WORKSPACE_LAYOUT_KEYS, LOCAL_WORKSPACE_LAYOUT_KEYS, assertSharedWorkspaceValues, preserveLocalTerminalLayout };
