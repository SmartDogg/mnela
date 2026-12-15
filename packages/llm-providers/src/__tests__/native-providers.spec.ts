import { afterEach, describe, expect, it, vi } from 'vitest';

import { AnthropicApiProvider } from '../anthropic-api-provider.js';
import { OpenAiResponsesProvider } from '../openai-responses-provider.js';
import type { ProviderFrame, ProviderRequest } from '../types.js';

async function collect(stream: AsyncGenerator<ProviderFrame>) {
  const frames: ProviderFrame[] = [];
  for await (const frame of stream) frames.push(frame);
  return frames;
}

function events(...items: { type: string; [field: string]: unknown }[]): Response {
  return new Response(
    items.map((item) => `event: ${item.type}\ndata: ${JSON.stringify(item)}\n\n`).join(''),
    {
      headers: { 'content-type': 'text/event-stream' },
    },
  );
}

const tool = {
  name: 'recall',
  description: 'Find matching notes',
  inputSchema: { type: 'object' },
};

afterEach(() => vi.unstubAllGlobals());

describe('native provider wire protocols', () => {
  it('sends a stateless Responses request and replays the provider item and tool output', async () => {
    const functionCall = {
      type: 'function_call',
      call_id: 'call_1',
      id: 'fc_1',
      name: 'recall',
      arguments: '{}',
    };
    const reasoning = {
      type: 'reasoning',
      id: 'rs_1',
      summary: [],
      encrypted_content: 'synthetic',
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        events({
          type: 'response.completed',
          response: {
            output: [reasoning, functionCall],
            usage: { input_tokens: 12, output_tokens: 8 },
          },
        }),
      )
      .mockResolvedValueOnce(
        events(
          { type: 'response.output_text.delta', delta: 'Found it' },
          { type: 'response.completed', response: { output: [] } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);
    const provider = new OpenAiResponsesProvider({
      id: 'test',
      kind: 'openai_responses',
      name: 'OpenAI',
      model: 'gpt-6.2-sol',
      apiKey: 'synthetic',
    });
    const request: ProviderRequest = {
      messages: [{ role: 'user', content: 'Recall' }],
      tools: [tool],
    };
    const frames = await collect(provider.stream(request));
    expect(frames).toContainEqual({ type: 'tool_call', id: 'call_1', name: 'recall', input: {} });
    const result = frames.find((frame) => frame.type === 'done');
    expect(result?.usage).toEqual({ inputTokens: 12, outputTokens: 8 });
    request.messages.push(
      {
        role: 'assistant',
        content: '',
        ...(result?.continuation ? { continuation: result.continuation } : {}),
      },
      { role: 'tool', content: 'synthetic result', toolUseId: 'call_1' },
    );
    expect(await collect(provider.stream(request))).toContainEqual({
      type: 'token',
      delta: 'Found it',
    });
    const options = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(JSON.parse(String(options.body))).toMatchObject({
      model: 'gpt-6.2-sol',
      store: false,
      include: ['reasoning.encrypted_content'],
      input: [
        { role: 'user', content: 'Recall' },
        reasoning,
        functionCall,
        { type: 'function_call_output', call_id: 'call_1', output: 'synthetic result' },
      ],
    });
  });

  it('uses the versioned Anthropic endpoint and preserves the tool-use block for the next turn', async () => {
    const block = { type: 'tool_use', id: 'toolu_1', name: 'recall', input: {} };
    const fetchMock = vi.fn().mockImplementation(async () =>
      events(
        {
          type: 'message_start',
          message: {
            id: 'msg_test',
            type: 'message',
            role: 'assistant',
            model: 'claude-sonnet-5-5',
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 10, output_tokens: 0 },
          },
        },
        { type: 'content_block_start', index: 0, content_block: block },
        { type: 'content_block_stop', index: 0 },
        {
          type: 'message_delta',
          delta: { stop_reason: 'tool_use', stop_sequence: null },
          usage: { output_tokens: 5 },
        },
        { type: 'message_stop' },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const provider = new AnthropicApiProvider({
      id: 'test',
      kind: 'anthropic_api',
      name: 'Anthropic',
      model: 'claude-sonnet-5-5',
      apiKey: 'synthetic',
    });
    const request: ProviderRequest = {
      messages: [{ role: 'user', content: 'Recall' }],
      tools: [tool],
    };
    const frames = await collect(provider.stream(request));
    expect(frames).toContainEqual({ type: 'tool_call', id: 'toolu_1', name: 'recall', input: {} });
    const result = frames.find((frame) => frame.type === 'done');
    request.messages.push(
      {
        role: 'assistant',
        content: '',
        ...(result?.continuation ? { continuation: result.continuation } : {}),
      },
      { role: 'tool', content: 'synthetic result', toolUseId: 'toolu_1' },
    );
    await collect(provider.stream(request));
    const options = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(new Headers(options.headers).get('anthropic-version')).toBe('2026-10-21');
    expect(JSON.parse(String(options.body))).toMatchObject({
      messages: [
        { role: 'user', content: 'Recall' },
        { role: 'assistant', content: [block] },
        {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'synthetic result' }],
        },
      ],
    });
  });
});
