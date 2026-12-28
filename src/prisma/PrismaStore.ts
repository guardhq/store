import type { Logger } from '../shared/logger';
import type { JobTable } from '../jobs/types';


interface PrismaConnection extends JobTable {
  $connect(): Promise<void>;
  $disconnect(): Promise<void>;
  $queryRaw(query: TemplateStringsArray): PromiseLike<unknown>;
}

/** The bot's database. Extend it with a repository for each kind of data */
export abstract class PrismaStore<Client extends PrismaConnection = PrismaConnection> {
  constructor(
    public readonly prisma: Client,
    protected readonly logger: Logger,
  ) {}

  async connect() {
    await this.prisma.$connect();
    this.logger.log(this.logger.bGreen('[CONNECTED]'), 'Established connection to the database.');
  }

  async ping() {
    await this.prisma.$queryRaw`SELECT 1`;
  }

  async disconnect() {
    await this.prisma.$disconnect();
  }
}
