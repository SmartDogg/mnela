import { All, Controller, Logger, Req, Res } from '@nestjs/common';
import { type Principal, scopeAllows } from '@mnela/db';
import { McpInputError, McpScopeError, runTool } from '@mnela/mcp-tools';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import type { Request, Response } from 'express';

import { MemoryService } from '../memory/memory.service.js';
import { memoryInstructions, registerMemoryTools } from '../memory/memory.tools.js';
import { ToolsService } from '../tools/tools.service.js';

@Controller('mcp')
export class TransportController {
  private readonly logger = new Logger(TransportController.name);

  constructor(
    private readonly tools: ToolsService,
    private readonly memory: MemoryService,
  ) {}

  @All()
  async handle(@Req() req: Request, @Res() res: Response): Promise<void> {
    const principal = req.principal;
    if (!principal) {
      res.status(500).json({ error: 'MCP authentication unavailable' });
      return;
    }

    const handler = createMcpHandler(() => this.createServer(principal), {
      onerror: () => this.logger.warn('MCP protocol request failed'),
    });
    await toNodeHandler(handler)(req, res, req.body);
  }

  private createServer(principal: Principal): McpServer {
    const server = new McpServer(
      { name: 'mnela', version: '2.0.0' },
      principal.projectId ? { instructions: memoryInstructions } : {},
    );
    if (principal.projectId) {
      registerMemoryTools(server, this.memory, { ...principal, projectId: principal.projectId });
      return server;
    }

    const ctx = this.tools.buildContext(principal);
    for (const tool of this.tools.getToolList()) {
      if (!scopeAllows(principal.scope, tool.scope)) continue;
      server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: tool.inputSchema,
          annotations: { readOnlyHint: tool.scope === 'read_only' },
        },
        async (args) => {
          try {
            const output = await runTool(tool, args, ctx);
            return {
              content: [{ type: 'text', text: JSON.stringify(output) }],
              structuredContent: output as Record<string, unknown>,
            };
          } catch (error) {
            this.logger.warn(`tool=${tool.name} principal=${principal.id} failed`);
            const message =
              error instanceof McpInputError || error instanceof McpScopeError
                ? error.message
                : 'Tool operation failed';
            return { isError: true, content: [{ type: 'text', text: message }] };
          }
        },
      );
    }
    return server;
  }
}
