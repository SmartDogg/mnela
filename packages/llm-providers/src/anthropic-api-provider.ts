import { readFile } from 'node:fs/promises';

import Anthropic from '@anthropic-ai/sdk';

import { providerError } from './provider-error.js';
import type {
  LLMProvider,
  ProviderConfig,
  ProviderFrame,
  ProviderRequest,
  ProviderTestResult,
} from './types.js';

export class AnthropicApiProvider implements LLMProvider {
  readonly supportsTools = true;
  readonly supportsVision = true;

  constructor(readonly config: ProviderConfig) {}

  async *stream(req: ProviderRequest): AsyncGenerator<ProviderFrame> {
    const start = Date.now();
    try {
      if (!this.config.apiKey) {
        yield { type: 'error', reason: 'auth', message: 'Anthropic API key required' };
        return;
      }
      const client = new Anthropic({
        apiKey: this.config.apiKey,
        baseURL: 'https://api.anthropic.com',
        maxRetries: 0,
        timeout: req.timeoutMs ?? 180_000,
      });
      const model = req.model ?? this.config.model;
      const messages: Anthropic.MessageParam[] = [];
      const system: string[] = [];
      let results: Anthropic.ToolResultBlockParam[] = [];
      let attachImage = req.image;
      for (const message of req.messages) {
        if (message.role === 'tool') {
          results.push({
            type: 'tool_result',
            tool_use_id: message.toolUseId!,
            content: message.content,
          });
          continue;
        }
        if (results.length) {
          messages.push({ role: 'user', content: results });
          results = [];
        }
        if (message.role === 'system') system.push(message.content);
        else if (message.role === 'assistant') {
          const blocks =
            message.continuation?.kind === 'anthropic_api'
              ? message.continuation.blocks
              : message.content;
          messages.push({ role: 'assistant', content: blocks });
        } else if (attachImage) {
          const mediaType = attachImage.mimeType as Anthropic.Base64ImageSource['media_type'];
          const data = (await readFile(attachImage.path)).toString('base64');
          messages.push({
            role: 'user',
            content: [
              { type: 'text', text: message.content },
              { type: 'image', source: { type: 'base64', media_type: mediaType, data } },
            ],
          });
          attachImage = undefined;
        } else messages.push({ role: 'user', content: message.content });
      }
      if (results.length) messages.push({ role: 'user', content: results });

      yield { type: 'start', model };
      const stream = client.messages.stream(
        {
          model,
          max_tokens: req.maxTokens ?? 4096,
          messages,
          system: system.join('\n\n'),
          ...(req.tools?.length
            ? {
                tools: req.tools.map(({ name, description, inputSchema }) => ({
                  name,
                  description,
                  input_schema: inputSchema as Anthropic.Tool['input_schema'],
                })),
              }
            : {}),
        },
        { ...(req.signal ? { signal: req.signal } : {}) },
      );

      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          yield { type: 'token', delta: event.delta.text };
        }
      }
      const result = await stream.finalMessage();
      if (result.stop_reason === 'max_tokens') {
        yield { type: 'error', reason: 'generic', message: 'Anthropic output token limit reached' };
        return;
      }
      for (const block of result.content) {
        if (block.type === 'tool_use')
          yield { type: 'tool_call', id: block.id, name: block.name, input: block.input };
      }
      yield {
        type: 'done',
        durationMs: Date.now() - start,
        usage: {
          inputTokens:
            result.usage.input_tokens +
            (result.usage.cache_creation_input_tokens ?? 0) +
            (result.usage.cache_read_input_tokens ?? 0),
          outputTokens: result.usage.output_tokens,
        },
        continuation: { kind: 'anthropic_api', blocks: result.content },
      };
    } catch (error) {
      yield providerError(error, req.signal);
    }
  }

  async test(): Promise<ProviderTestResult> {
    const start = Date.now();
    if (!this.config.apiKey)
      return { ok: false, latencyMs: 0, error: 'Anthropic API key required' };
    try {
      const client = new Anthropic({
        apiKey: this.config.apiKey,
        baseURL: 'https://api.anthropic.com',
        timeout: 15_000,
        maxRetries: 0,
      });
      await client.models.retrieve(this.config.model);
      return { ok: true, latencyMs: Date.now() - start, version: this.config.model, toolUse: true };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: providerError(error).message ?? 'Connection failed',
      };
    }
  }
}
