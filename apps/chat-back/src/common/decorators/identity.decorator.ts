import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import {
  ANONYMOUS_IDENTITY,
  getVerifiedRequestIdentity,
  type RequestWithVerifiedIdentity,
} from '../../middleware/identity.js';

export const Identity = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => {
    const request = ctx
      .switchToHttp()
      .getRequest<RequestWithVerifiedIdentity>();
    return getVerifiedRequestIdentity(request) ?? ANONYMOUS_IDENTITY;
  },
);
