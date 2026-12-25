import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { idSchema } from '../auth/auth.schemas.js';
import { blockUserSchema, listUsersSchema } from './users.schemas.js';
import { UsersService } from './users.service.js';

@ApiTags('Users')
@Controller('v1')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Hồ sơ của mình' })
  me(@CurrentUser() user: AuthUser) {
    return this.users.get(user.id);
  }

  @Roles('admin', 'support')
  @Get('admin/users')
  @ApiOperation({ summary: 'Lấy danh sách người dùng' })
  list(
    @Query({ schema: listUsersSchema }) query: z.infer<typeof listUsersSchema>,
  ) {
    return this.users.list(query);
  }

  @Roles('admin')
  @Post('admin/users/:id/block')
  @HttpCode(200)
  @ApiOperation({ summary: 'Khóa tài khoản và đăng xuất mọi thiết bị' })
  block(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: blockUserSchema }) body: z.infer<typeof blockUserSchema>,
    @Req() request: FastifyRequest,
  ) {
    return this.users.setStatus(id, 'blocked', actor, request.ip, body.reason);
  }

  @Roles('admin')
  @Post('admin/users/:id/unblock')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mở khóa tài khoản' })
  unblock(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Req() request: FastifyRequest,
  ) {
    return this.users.setStatus(id, 'active', actor, request.ip);
  }
}
