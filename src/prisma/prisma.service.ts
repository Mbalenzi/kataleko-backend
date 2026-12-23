import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private keepAlive?: NodeJS.Timeout;

  async onModuleInit() {
    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await this.$connect();
        this.logger.log('Database connected.');
        break;
      } catch (err) {
        this.logger.warn(`DB connect attempt ${attempt}/${maxAttempts} failed (Neon may be waking). Retrying in 3s...`);
        if (attempt === maxAttempts) throw err;
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
    this.keepAlive = setInterval(() => {
      this.$queryRaw`SELECT 1`.catch(() => {});
    }, 4 * 60 * 1000);
  }

  async onModuleDestroy() {
    if (this.keepAlive) clearInterval(this.keepAlive);
    await this.$disconnect();
  }
}