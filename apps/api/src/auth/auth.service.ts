import crypto from 'node:crypto';

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AdminUserRepository, AuthTokenRepository } from '@mnela/db';
import { type AdminUser, type AuthToken, Prisma } from '@prisma/client';
import argon2 from 'argon2';

import { AdminBootstrap } from './admin-bootstrap.service.js';
import { SessionStore } from './session.store.js';
import type { TokenScope } from './types.js';

const TOKEN_PREFIX = 'mn_';

export interface LoginResult {
  sessionId: string;
  ttlSeconds: number;
  adminUser: AdminUser;
}

export interface CreateTokenInput {
  name: string;
  scope: TokenScope;
  expiresInDays?: number;
  projectId?: string;
}

export interface CreatedToken {
  plaintext: string;
  record: AuthToken;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly admins: AdminUserRepository,
    private readonly tokens: AuthTokenRepository,
    private readonly sessions: SessionStore,
    private readonly bootstrap: AdminBootstrap,
  ) {}

  async login(username: string, password: string): Promise<LoginResult> {
    const user = await this.admins.findByUsername(username);
    if (!user) throw new UnauthorizedException('Invalid credentials');
    const ok = await argon2.verify(user.passwordHash, password);
    if (!ok) throw new UnauthorizedException('Invalid credentials');
    await this.admins.touchLastLogin(user.id);
    const session = await this.sessions.create(user.id);
    return { sessionId: session.id, ttlSeconds: session.ttlSeconds, adminUser: user };
  }

  async hasAnyAdmin(): Promise<boolean> {
    return (await this.admins.count()) > 0;
  }

  /**
   * Creates the very first admin user when the AdminUser table is empty,
   * then opens a session so the wizard can keep going without a second
   * login round-trip. Throws 403 if any admin already exists — the
   * endpoint is single-shot per install.
   */
  async bootstrapFirstAdmin(username: string, password: string): Promise<LoginResult> {
    const user = await this.bootstrap.createFirst(username, password);
    if (!user) {
      throw new ForbiddenException(
        'Admin user already exists. Use POST /auth/login or contact an admin to reset.',
      );
    }
    const session = await this.sessions.create(user.id);
    return { sessionId: session.id, ttlSeconds: session.ttlSeconds, adminUser: user };
  }

  async logout(sessionId: string): Promise<void> {
    await this.sessions.destroy(sessionId);
  }

  async findAdmin(id: string): Promise<AdminUser | null> {
    return this.admins.findById(id);
  }

  /**
   * Rotates the calling admin's password. Verifies `currentPassword`
   * first — never trust a session-cookie alone for credential changes
   * (someone with a stolen cookie shouldn't be able to lock the real
   * admin out). All *other* sessions for this user get invalidated so a
   * compromised device can't keep its foothold; the caller's own session
   * stays alive because the controller hands sessionStore a keepalive id.
   */
  async changePassword(
    adminId: string,
    currentPassword: string,
    newPassword: string,
    keepSessionId: string,
  ): Promise<number> {
    const user = await this.admins.findById(adminId);
    if (!user) throw new UnauthorizedException('Invalid session');
    const ok = await argon2.verify(user.passwordHash, currentPassword);
    if (!ok) throw new UnauthorizedException('Current password is incorrect');
    const newHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    await this.admins.updatePassword(adminId, newHash);
    return this.sessions.destroyAllForUserExcept(adminId, keepSessionId);
  }

  async createToken(input: CreateTokenInput): Promise<CreatedToken> {
    const raw = crypto.randomBytes(32).toString('base64url');
    const plaintext = `${TOKEN_PREFIX}${raw}`;
    const tokenHash = sha256Hex(plaintext);
    const expiresAt =
      input.expiresInDays !== undefined
        ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
        : null;
    if (input.projectId && input.scope === 'admin') {
      throw new BadRequestException('Project tokens cannot have admin scope');
    }
    try {
      const record = await this.tokens.create({
        name: input.name,
        tokenHash,
        scope: input.scope,
        expiresAt,
        ...(input.projectId ? { projectId: input.projectId } : {}),
      });
      return { plaintext, record };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new BadRequestException('Project does not exist');
      }
      throw error;
    }
  }

  async validateToken(plaintext: string): Promise<AuthToken | null> {
    if (!plaintext.startsWith(TOKEN_PREFIX)) return null;
    const tokenHash = sha256Hex(plaintext);
    const record = await this.tokens.findByHash(tokenHash);
    if (!record || record.revokedAt || record.projectId) return null;
    if (record.expiresAt && record.expiresAt.getTime() < Date.now()) return null;
    void this.tokens.touchLastUsed(record.id).catch(() => undefined);
    return record;
  }

  async revokeToken(id: string): Promise<AuthToken> {
    return this.tokens.revoke(id);
  }

  async listTokens(): Promise<AuthToken[]> {
    return this.tokens.list();
  }
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}
