import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { AdminUserRepository, PrismaService } from '@mnela/db';
import argon2 from 'argon2';

import { loadEnv } from '../env.js';

@Injectable()
export class AdminBootstrap implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminBootstrap.name);

  constructor(
    private readonly admins: AdminUserRepository,
    private readonly prisma: PrismaService,
  ) {}

  async createFirst(username: string, password: string) {
    if (await this.admins.count()) return null;
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    return this.prisma.runInTx(async (tx) => {
      // Serialize setup across processes, including the env-driven bootstrap.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1784653052)`;
      if (await this.admins.count()) return null;
      return this.admins.create({ username, passwordHash });
    });
  }

  async onApplicationBootstrap(): Promise<void> {
    const env = loadEnv();
    if (!env.ADMIN_INITIAL_USERNAME || !env.ADMIN_INITIAL_PASSWORD) {
      return;
    }
    const admin = await this.createFirst(env.ADMIN_INITIAL_USERNAME, env.ADMIN_INITIAL_PASSWORD);
    if (admin) this.logger.log('Bootstrapped the initial admin user');
  }
}
