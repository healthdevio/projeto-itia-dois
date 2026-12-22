import {
  Controller,
  Get,
  Post,
  Req,
  Body,
  Inject,
  Headers,
  Param,
  ParseUUIDPipe,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
  UseGuards,
  Header,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiHeader, ApiTags, ApiConsumes, ApiBody } from '@nestjs/swagger';
import {
  MemberGuard,
  type AdminRequest,
} from '../services/knowledge/knowledge-upload-authorization.js';
import {
  account,
  findAgent,
  register,
  nameOf,
} from '../services/knowledge/account.js';
import {
  KnowledgeUploadService,
  type UploadFileInput,
} from '../services/knowledge/knowledge-upload.service.js';
const ok = async <T>(data: Promise<T>) => ({ success: true, data: await data });
@Controller('api/knowledge/documents')
@ApiTags('Documentos')
@ApiHeader({ name: 'X-Omnia-Tenant-Token', required: true })
@UseGuards(MemberGuard)
export class KnowledgeDocumentsController {
  constructor(
    @Inject(KnowledgeUploadService)
    private readonly uploads: KnowledgeUploadService,
  ) {}
  @Get('account') @Header('Cache-Control', 'no-store') account(
    @Req() r: AdminRequest,
  ) {
    return ok(account(r.scope));
  }
  @Post('hosts') createHost(
    @Req() r: AdminRequest,
    @Body('name') name: unknown,
  ) {
    return ok(register(r.scope, nameOf(name), false));
  }
  @Get('agents/:id')
  @Header('Cache-Control', 'no-store')
  getAgent(@Req() r: AdminRequest, @Param('id', ParseUUIDPipe) id: string) {
    return ok(findAgent(r.scope, id));
  }
  @Post('agents') agent(@Req() r: AdminRequest, @Body('name') name: unknown) {
    return ok(register(r.scope, nameOf(name), true));
  }
  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 0 },
      preservePath: true,
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  upload(
    @Req() r: AdminRequest,
    @UploadedFile() f: UploadFileInput,
    @Headers('idempotency-key') key: string,
    @Headers('x-replace-document') replace?: string,
  ) {
    return ok(this.uploads.upload(r.scope, f, key, replace));
  }
  @Get() @Header('Cache-Control', 'no-store') list(@Req() r: AdminRequest) {
    return ok(this.uploads.list(r.scope));
  }
  @Get(':id') @Header('Cache-Control', 'no-store') get(
    @Req() r: AdminRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return ok(this.uploads.list(r.scope, id).then((x) => x.jobs[0]));
  }
  @Get(':id/original') @Header('Cache-Control', 'no-store') async original(
    @Req() r: AdminRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const f = await this.uploads.original(r.scope, id);
    return new StreamableFile(f.data, {
      type: 'application/octet-stream',
      disposition:
        "attachment; filename*=UTF-8''" + encodeURIComponent(f.filename),
    });
  }
  @Post(':id/retry') retry(
    @Req() r: AdminRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return ok(this.uploads.change(r.scope, id, 'retry'));
  }
  @Post(':id/remove') remove(
    @Req() r: AdminRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return ok(this.uploads.change(r.scope, id, 'remove'));
  }
  @Post(':id/discard') discard(
    @Req() r: AdminRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return ok(this.uploads.change(r.scope, id, 'discard'));
  }
  @Post(':id/validate') validate(
    @Req() r: AdminRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return ok(this.uploads.release(r.scope, id, 'validate'));
  }
  @Post(':id/publish') publish(
    @Req() r: AdminRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return ok(this.uploads.release(r.scope, id, 'publish'));
  }
  @Post(':id/abandon') abandon(
    @Req() r: AdminRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return ok(this.uploads.release(r.scope, id, 'abandon'));
  }
}
