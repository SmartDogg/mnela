import { z, type ZodTypeAny } from 'zod';

import type { ProviderTool } from './types.js';

export function zodToJsonSchema(schema: ZodTypeAny): Record<string, unknown> {
  const { $schema: _dialect, ...json } = z.toJSONSchema(schema, { io: 'input', target: 'draft-7' });
  return json;
}

export function toolDefinitionToProviderTool(tool: {
  name: string;
  description: string;
  inputSchema: ZodTypeAny;
}): ProviderTool {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: zodToJsonSchema(tool.inputSchema),
  };
}
