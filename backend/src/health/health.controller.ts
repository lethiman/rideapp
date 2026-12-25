import {
  Controller,
  Get,
  Inject,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';
import { Public } from '../modules/auth/auth.decorators.js';

@ApiTags('Health')
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Get('live')
  @ApiOperation({ summary: 'Ứng dụng còn chạy không' })
  @ApiOkResponse({ description: 'Ứng dụng đang chạy' })
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Ứng dụng và CSDL đã sẵn sàng chưa' })
  @ApiOkResponse({ description: 'Sẵn sàng nhận yêu cầu' })
  @ApiServiceUnavailableResponse({ description: 'Không kết nối được CSDL' })
  async ready() {
    try {
      await this.pool.query('SELECT 1');
    } catch (error) {
      this.logger.error(error);
      throw new ServiceUnavailableException({
        code: 'DATABASE_UNAVAILABLE',
        message: 'Không kết nối được cơ sở dữ liệu',
      });
    }
    return { status: 'ok', database: 'ok' };
  }
}
