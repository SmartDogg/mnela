import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const KIND = z.enum(['claude_cli', 'anthropic_api', 'openai_compat', 'openai_responses']);

const baseUrl = z.url().refine((value) => {
  const url = new URL(value);
  return (
    ['http:', 'https:'].includes(url.protocol) &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash
  );
}, 'Use an HTTP(S) base URL without credentials, a query, or a fragment');

const extra = z
  .object({ headers: z.record(z.string(), z.string()).optional() })
  .catchall(z.unknown());

export const CreateProviderSchema = z
  .object({
    name: z.string().min(1).max(100),
    kind: KIND,
    model: z.string().min(0).max(200).default(''),
    baseUrl: baseUrl.optional(),
    apiKey: z.string().min(1).optional(),
    extra: extra.optional(),
  })
  .refine((v) => v.kind !== 'openai_compat' || (v.baseUrl && v.baseUrl.length > 0), {
    message: 'baseUrl is required for openai_compat providers',
    path: ['baseUrl'],
  })
  .refine((v) => !['anthropic_api', 'openai_responses'].includes(v.kind) || Boolean(v.apiKey), {
    message: 'An API key is required for the direct provider',
    path: ['apiKey'],
  })
  .refine((v) => v.kind === 'claude_cli' || v.model.length > 0, {
    message: 'model is required for API-backed providers',
    path: ['model'],
  });
export class CreateProviderDto extends createZodDto(CreateProviderSchema) {}

export const UpdateProviderSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  model: z.string().min(1).max(200).optional(),
  baseUrl: baseUrl.nullable().optional(),
  /** Pass null to clear, omit to keep, pass string to rotate. */
  apiKey: z.union([z.string().min(1), z.null()]).optional(),
  extra: extra.nullable().optional(),
});
export class UpdateProviderDto extends createZodDto(UpdateProviderSchema) {}

export const SetDefaultProviderSchema = z.object({
  feature: z.enum(['default', 'ask', 'enrichment', 'vision', 'projectContext']),
  /** Empty string clears the override. */
  providerId: z.string().min(0).max(200),
});
export class SetDefaultProviderDto extends createZodDto(SetDefaultProviderSchema) {}

export const ApplyDefaultEverywhereSchema = z.object({
  providerId: z.string().min(1).max(200),
});
export class ApplyDefaultEverywhereDto extends createZodDto(ApplyDefaultEverywhereSchema) {}
