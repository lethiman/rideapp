import { z } from 'zod';
import { phoneSchema } from '../auth/auth.schemas.js';

export const listUsersSchema = z.object({
  phone: phoneSchema.optional(),
  /** ID cuối của trang trước. */
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const blockUserSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
