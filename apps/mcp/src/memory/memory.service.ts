import { Injectable } from '@nestjs/common';
import { AuditLogRepository, DecisionRepository, PrismaService } from '@mnela/db';
import { type AgentMemory, type HandoffStatus, Prisma } from '@prisma/client';

export class MemoryError extends Error {}

export interface ProjectActor {
  projectId: string;
  id: string;
}

interface SessionInput {
  id: string;
  title: string;
  summary: string;
  agent: string;
  branch?: string | undefined;
  files: string[];
  nextSteps: string[];
}

interface SearchInput {
  query?: string | undefined;
  kind?: 'decision' | 'session' | 'handoff' | undefined;
  actionable?: boolean | undefined;
  limit: number;
  offset: number;
}

interface Hit {
  kind: 'decision' | 'session' | 'handoff';
  id: string;
  title: string;
  preview: string;
  status: string | null;
  version: number | null;
  createdAt: Date;
}

const untrusted = { contentTrust: 'untrusted_project_data' } as const;
const memoryVector = Prisma.sql`setweight(to_tsvector('simple', "title"), 'A') || setweight(to_tsvector('simple', "summary"), 'B')`;
const decisionVector = Prisma.sql`setweight(to_tsvector('simple', "title"), 'A') || setweight(to_tsvector('simple', "decision"), 'B')`;
const actionable = Prisma.sql`("status" = 'pending' OR ("status" = 'claimed' AND "leaseUntil" <= CURRENT_TIMESTAMP))`;

@Injectable()
export class MemoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly decisions: DecisionRepository,
    private readonly audit: AuditLogRepository,
  ) {}

  async project(projectId: string) {
    const project = await this.prisma.client.project.findUnique({
      where: { id: projectId },
      select: { id: true, name: true, slug: true, description: true, contextMd: true },
    });
    if (!project) throw new MemoryError('Project unavailable');
    return {
      ...untrusted,
      project: {
        ...project,
        description: excerpt(project.description, 500),
        contextMd: excerpt(project.contextMd, 1500),
      },
    };
  }

  async search(projectId: string, input: SearchInput) {
    const query = Prisma.sql`websearch_to_tsquery('simple', ${input.query ?? ''})`;
    const rank = (vector: Prisma.Sql) =>
      input.query ? Prisma.sql`ts_rank((${vector}), ${query})` : Prisma.sql`0::real`;
    const match = (vector: Prisma.Sql) =>
      input.query ? Prisma.sql`AND (${vector}) @@ ${query}` : Prisma.empty;

    const candidates: Prisma.Sql[] = [];
    if (!input.kind || input.kind !== 'decision') {
      const kind = input.actionable ? 'handoff' : input.kind;
      candidates.push(Prisma.sql`
        SELECT "kind"::text AS kind, "id"::text AS id, "title", left("summary", 180) AS preview,
          CASE WHEN ${actionable} THEN 'pending' ELSE "status"::text END AS status,
          "version", "createdAt", ${rank(memoryVector)} AS score
        FROM "AgentMemory" WHERE "projectId" = ${projectId}
        ${kind ? Prisma.sql`AND "kind" = ${kind}::"AgentMemoryKind"` : Prisma.empty}
        ${input.actionable ? Prisma.sql`AND ${actionable}` : Prisma.empty} ${match(memoryVector)}`);
    }
    if (!input.actionable && (!input.kind || input.kind === 'decision')) {
      candidates.push(Prisma.sql`
        SELECT 'decision' AS kind, "id", left("title", 160) AS title, left("decision", 180) AS preview,
          left("status", 40) AS status, NULL::int AS version, "decidedAt" AS "createdAt",
          ${rank(decisionVector)} AS score
        FROM "Decision" WHERE "projectId" = ${projectId} ${match(decisionVector)}`);
    }

    const hits = await this.prisma.client.$queryRaw<Hit[]>(Prisma.sql`
      SELECT kind, id, title, preview, status, version, "createdAt"
      FROM (${Prisma.join(candidates, ' UNION ALL ')}) AS records
      ORDER BY score DESC, "createdAt" DESC, kind, id
      LIMIT ${input.limit + 1} OFFSET ${input.offset}`);
    return {
      ...untrusted,
      hits: hits.slice(0, input.limit),
      nextOffset:
        hits.length > input.limit && input.offset + input.limit <= 10000
          ? input.offset + input.limit
          : null,
    };
  }

  async get(projectId: string, kind: Hit['kind'], id: string) {
    if (kind === 'decision') {
      const row = await this.prisma.client.decision.findFirst({ where: { projectId, id } });
      if (!row) throw new MemoryError('Record unavailable');
      const { title, decision, context, consequences, status, decidedAt } = row;
      return {
        ...untrusted,
        record: {
          id,
          kind,
          title: excerpt(title, 160),
          decision: excerpt(decision),
          context: excerpt(context),
          consequences: excerpt(consequences),
          status: excerpt(status, 40),
          decidedAt,
        },
      };
    }
    const row = await this.prisma.client.agentMemory.findFirst({ where: { projectId, id, kind } });
    if (!row) throw new MemoryError('Record unavailable');
    return { ...untrusted, record: publicMemory(row) };
  }

  async saveDecision(
    actor: ProjectActor,
    input: {
      title: string;
      decision: string;
      context?: string | undefined;
      consequences?: string | undefined;
    },
  ) {
    return this.prisma.runInTx(async () => {
      const record = await this.decisions.create({
        projectId: actor.projectId,
        title: input.title,
        decision: input.decision,
        context: input.context ?? null,
        consequences: input.consequences ?? null,
      });
      await this.log(actor, 'save_decision', 'Decision', record.id);
      return { id: record.id };
    });
  }

  async save(actor: ProjectActor, kind: 'session' | 'handoff', input: SessionInput) {
    return this.prisma.runInTx(async (tx) => {
      const data = { ...input, branch: input.branch ?? null, kind };
      const { count } = await tx.agentMemory.createMany({
        data: {
          ...data,
          projectId: actor.projectId,
          status: kind === 'handoff' ? 'pending' : null,
        },
        skipDuplicates: true,
      });
      const { id } = input;
      if (count === 0) {
        const row = await tx.agentMemory.findUniqueOrThrow({
          where: { projectId_id: { projectId: actor.projectId, id } },
        });
        const previous = {
          ...data,
          kind: row.kind,
          title: row.title,
          summary: row.summary,
          agent: row.agent,
          files: row.files,
          nextSteps: row.nextSteps,
          branch: row.branch,
        };
        if (JSON.stringify(previous) !== JSON.stringify(data)) {
          throw new MemoryError('Record ID already used for different content');
        }
      } else {
        await this.log(
          actor,
          kind === 'handoff' ? 'publish_handoff' : 'save_session',
          'AgentMemory',
          id,
        );
      }
      return { id };
    });
  }

  async transition(
    actor: ProjectActor,
    id: string,
    version: number,
    action: 'claim' | 'release' | 'complete',
    outcome?: string,
  ) {
    return this.prisma.runInTx(async (tx) => {
      const now = new Date();
      const claim = action === 'claim';
      const status: HandoffStatus = claim
        ? 'claimed'
        : action === 'release'
          ? 'pending'
          : 'completed';
      const eligibility: Prisma.AgentMemoryWhereInput = claim
        ? { OR: [{ status: 'pending' }, { status: 'claimed', leaseUntil: { lte: now } }] }
        : { status: 'claimed', claimOwner: actor.id, leaseUntil: { gt: now } };
      const { count } = await tx.agentMemory.updateMany({
        where: { id, projectId: actor.projectId, kind: 'handoff', version, ...eligibility },
        data: {
          version: { increment: 1 },
          status,
          claimOwner: claim ? actor.id : null,
          leaseUntil: claim ? new Date(now.getTime() + 60 * 60 * 1000) : null,
          outcome: status === 'completed' ? (outcome ?? null) : null,
        },
      });
      if (count === 0)
        throw new MemoryError(
          'Handoff unavailable for this transition. Refresh its status and version.',
        );
      const record = await tx.agentMemory.findUniqueOrThrow({
        where: { projectId_id: { projectId: actor.projectId, id } },
      });
      await this.log(actor, `${action}_handoff`, 'AgentMemory', id);
      return { ...untrusted, record: publicMemory(record) };
    });
  }

  private log(actor: ProjectActor, action: string, targetType: string, targetId: string) {
    return this.audit.create({
      action: `mcp.memory.${action}`,
      actor: `token:${actor.id}`,
      targetType,
      targetId,
    });
  }
}

function excerpt(value: string | null, max = 2200): string | null {
  if (value === null || value.length <= max) return value;
  return Array.from(value).slice(0, max).join('') + '…';
}

function publicMemory({ projectId: _projectId, claimOwner: _claimOwner, ...row }: AgentMemory) {
  if (row.status === 'claimed' && row.leaseUntil && row.leaseUntil.getTime() <= Date.now()) {
    return { ...row, status: 'pending' as const, leaseUntil: null };
  }
  return row;
}
