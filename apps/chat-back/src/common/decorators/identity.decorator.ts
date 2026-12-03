import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { ANONYMOUS_IDENTITY } from '../../middleware/identity.js';

export const Identity = createParamDecorator(
  (_data: unknown, _ctx: ExecutionContext) => ANONYMOUS_IDENTITY,
);
