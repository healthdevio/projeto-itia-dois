import {
  Body,
  Get,
  UnauthorizedException,
  Controller,
  Header,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  directScope,
  cookieName,
  sessionAge,
  loginAdmin,
  logoutAdmin,
} from '../services/knowledge/admin-session.js';

const options = {
  secure: true,
  httpOnly: true,
  sameSite: 'strict',
  path: '/',
} as const;

@Controller('api/admin')
export class AdminSessionController {
  @Get('session')
  @Header('Cache-Control', 'no-store')
  async status(@Req() req: Request) {
    try {
      await directScope(req);
      return { authenticated: true };
    } catch (err) {
      if (err instanceof UnauthorizedException) return { authenticated: false };
      throw err;
    }
  }
  @Post('login')
  @Header('Cache-Control', 'no-store')
  async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const token = await loginAdmin(req, body);
    res.cookie(cookieName, token, { ...options, maxAge: sessionAge * 1000 });
    return { success: true };
  }
  @Post('logout')
  @Header('Cache-Control', 'no-store')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await logoutAdmin(req);
    res.clearCookie(cookieName, options);
    return { success: true };
  }
}
