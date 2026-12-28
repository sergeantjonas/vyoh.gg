import { Controller, Get, Header, Res } from '@nestjs/common';
import { type HealthResponse, readDeployment } from '@vyoh/shared';
import type { Response } from 'express';
import { DatabaseCheck } from './database-check.service';

@Controller('health')
export class HealthController {
  private readonly deployment = readDeployment(process.env);

  constructor(private readonly database: DatabaseCheck) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthResponse> {
    if (await this.database.answers()) return { status: 'ok', ...this.deployment };
    res.status(503);
    return { status: 'the database does not answer', ...this.deployment };
  }
}
