export type ToolText = { type: "text"; text: string };
export type ToolResult = { content: ToolText[]; isError?: boolean };
export type ApiCall = (path: string, init?: RequestInit) => Promise<any>;

/** Shared business logic for the original ten Baton MCP tools. */
export function executeTool(
  name: string,
  args: Record<string, unknown> | undefined,
  callApi: ApiCall,
  dashboardUrl?: string
): Promise<ToolResult>;
