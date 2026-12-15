CREATE TYPE "AgentMemoryKind" AS ENUM ('session', 'handoff');
CREATE TYPE "HandoffStatus" AS ENUM ('pending', 'claimed', 'completed');

ALTER TABLE "AuthToken" ADD COLUMN "projectId" TEXT;
ALTER TABLE "AuthToken" ADD CONSTRAINT "AuthToken_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuthToken" ADD CONSTRAINT "AuthToken_project_scope_check"
  CHECK ("projectId" IS NULL OR "scope" IN ('mcp', 'read_only'));
CREATE INDEX "AuthToken_projectId_idx" ON "AuthToken" ("projectId");

CREATE TABLE "AgentMemory" (
  "projectId" TEXT NOT NULL REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "id" UUID NOT NULL,
  "kind" "AgentMemoryKind" NOT NULL,
  "title" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "agent" TEXT NOT NULL,
  "branch" TEXT,
  "files" TEXT[] NOT NULL,
  "nextSteps" TEXT[] NOT NULL,
  "status" "HandoffStatus",
  "version" INTEGER NOT NULL DEFAULT 1,
  "claimOwner" TEXT,
  "leaseUntil" TIMESTAMP(3),
  "outcome" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("projectId", "id"),
  CONSTRAINT "AgentMemory_kind_status_check" CHECK (("kind" = 'session') = ("status" IS NULL))
);

CREATE INDEX "AgentMemory_projectId_kind_createdAt_idx" ON "AgentMemory" ("projectId", "kind", "createdAt");
CREATE INDEX "AgentMemory_search_idx" ON "AgentMemory" USING GIN
  ((setweight(to_tsvector('simple', "title"), 'A') || setweight(to_tsvector('simple', "summary"), 'B')));
CREATE INDEX "Decision_memory_search_idx" ON "Decision" USING GIN
  ((setweight(to_tsvector('simple', "title"), 'A') || setweight(to_tsvector('simple', "decision"), 'B')))
  WHERE "projectId" IS NOT NULL;
