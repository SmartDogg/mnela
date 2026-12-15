import { readFile } from 'node:fs/promises';

import OpenAI from 'openai';
import type { ResponseInput } from 'openai/resources/responses/responses';

import { providerError } from './provider-error.js';
import type {
  LLMProvider,
  ProviderConfig,
  ProviderFrame,
  ProviderRequest,
  ProviderTestResult,
} from './types.js';

export class OpenAiResponsesProvider implements LLMProvider {
  readonly supportsTools = true;
  readonly supportsVision = true;

  constructor(readonly config: ProviderConfig) {}

  private client(timeout: number) {
    return new OpenAI({
      apiKey: this.config.apiKey!,
      baseURL: 'https://api.openai.com/v1',
      timeout,
      maxRetries: 0,
    });
  }

  async *stream(req: ProviderRequest): AsyncGenerator<ProviderFrame> {
    const start = Date.now();
    if (!this.config.apiKey) {
      yield { type: 'error', reason: 'auth', message: 'OpenAI API key required' };
      return;
    }
    try {
      const client = this.client(req.timeoutMs ?? 180_000);
      const model = req.model ?? this.config.model;
      const input: ResponseInput = [];
      let attachImage = req.image;
      for (const message of req.messages) {
        if (message.role === 'tool') {
          input.push({
            type: 'function_call_output',
            call_id: message.toolUseId!,
            output: message.content,
          });
        } else if (message.continuation?.kind === 'openai_responses') {
          input.push(...message.continuation.items);
        } else if (message.role === 'user' && attachImage) {
          const data = (await readFile(attachImage.path)).toString('base64');
          input.push({
            role: 'user',
            content: [
              { type: 'input_text', text: message.content },
              {
                type: 'input_image',
                detail: 'auto',
                image_url: `data:${attachImage.mimeType};base64,${data}`,
              },
            ],
          });
          attachImage = undefined;
        } else {
          input.push({
            role: message.role === 'system' ? 'developer' : message.role,
            content: message.content,
          });
        }
      }

      yield { type: 'start', model };
      const stream = await client.responses.create(
        {
          model,
          input,
          store: false,
          stream: true,
          max_output_tokens: req.maxTokens ?? 4096,
          include: ['reasoning.encrypted_content'],
          ...(req.tools?.length
            ? {
                tools: req.tools.map(({ name, description, inputSchema }) => ({
                  type: 'function' as const,
                  name,
                  description,
                  parameters: inputSchema,
                  strict: false,
                })),
              }
            : {}),
        },
        { ...(req.signal ? { signal: req.signal } : {}) },
      );

      for await (const event of stream) {
        if (event.type === 'response.output_text.delta')
          yield { type: 'token', delta: event.delta };
        if (
          event.type === 'response.failed' ||
          event.type === 'response.incomplete' ||
          event.type === 'error'
        ) {
          yield { type: 'error', reason: 'generic', message: 'OpenAI response did not complete' };
          return;
        }
        if (event.type === 'response.completed') {
          const { output, usage } = event.response;
          const items: ResponseInput = [];
          for (const item of output) {
            if (item.type === 'message' || item.type === 'reasoning') items.push(item);
            if (item.type === 'function_call') {
              items.push(item);
              yield {
                type: 'tool_call',
                id: item.call_id,
                name: item.name,
                input: JSON.parse(item.arguments) as unknown,
              };
            }
          }
          yield {
            type: 'done',
            durationMs: Date.now() - start,
            ...(usage
              ? { usage: { inputTokens: usage.input_tokens, outputTokens: usage.output_tokens } }
              : {}),
            continuation: { kind: 'openai_responses', items },
          };
          return;
        }
      }
      yield {
        type: 'error',
        reason: 'unavailable',
        message: 'OpenAI response stream closed early',
      };
    } catch (error) {
      yield providerError(error, req.signal);
    }
  }

  async test(): Promise<ProviderTestResult> {
    const start = Date.now();
    if (!this.config.apiKey) return { ok: false, latencyMs: 0, error: 'OpenAI API key required' };
    try {
      await this.client(15_000).models.retrieve(this.config.model);
      return { ok: true, latencyMs: Date.now() - start, version: this.config.model };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: providerError(error).message ?? 'Connection failed',
      };
    }
  }
}
