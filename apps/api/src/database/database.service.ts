import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';
import { databasePoolConfig } from '../common/database';

@Injectable()
export class DatabaseService extends Pool implements OnModuleDestroy {
  constructor() {
    super(databasePoolConfig());
    this.on('error', () => console.error('Database idle connection failed'));
  }

  async onModuleDestroy() {
    if (!this.ended) await this.end();
  }
}
