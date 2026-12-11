import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import {
  ANONYMOUS_IDENTITY,
  type AuthenticatedRequest,
  type RequestIdentity,
} from '../../middleware/identity.js';

export const Identity = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestIdentity => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    return request.identity ?? ANONYMOUS_IDENTITY;
  },
);
