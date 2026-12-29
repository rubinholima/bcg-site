import { Body, Controller, Get, Param, Post, Query, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { JwtAuthGuard, type CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { DashboardRolesGuard } from '../auth/roles.guard';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { RequireModule } from '../auth/require-module.decorator';
import { InventoryEntriesService } from './inventory-entries.service';
import { EntryInput, ClassificationInput, VerifyInput, CorrectionInput, ReturnInput } from './inventory-entry.util';

type Authenticated = Request & { user: CognitoJwtPayload };

@Controller('compras/inventory-entries/:tenantId')
@UseGuards(JwtAuthGuard, DashboardRolesGuard, ModuleAccessGuard)
@RequireModule(['adm_estoque', 'adm_compras'])
export class InventoryEntriesController {
  constructor(private readonly entries: InventoryEntriesService) {}

  private scope(req: Authenticated) {
    return this.entries.access(req.user, String(req.params.tenantId));
  }

  @Get('options')
  async options(@Req() req: Authenticated) {
    return this.entries.options(await this.scope(req));
  }

  @Get('reconciliation')
  @RequireModule('finance_inventory_reconcile')
  async queue(@Req() req: Authenticated) {
    return this.entries.reconciliation(await this.scope(req));
  }

  @Get(':id/obligations')
  @RequireModule('finance_inventory_reconcile')
  async obligations(@Req() req: Authenticated, @Param('id') id: string, @Query('version') version: string) {
    return this.entries.obligations(await this.scope(req), id, version);
  }

  @Get(':id/document')
  @RequireModule('finance_inventory_reconcile')
  async document(@Req() req: Authenticated, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return this.stream(await this.entries.supportingDocument(await this.scope(req), id), res);
  }

  @Get('history')
  async history(@Req() req: Authenticated, @Query() query: Record<string, string>) {
    return this.entries.history(await this.scope(req), query);
  }

  @Get('history/:id')
  async trail(@Req() req: Authenticated, @Param('id') id: string) {
    return this.entries.trail(await this.scope(req), id);
  }

  @Post('evidence')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async upload(@Req() req: Authenticated, @UploadedFile() file: { buffer: Buffer; mimetype: string }) {
    return this.entries.upload(await this.scope(req), file);
  }

  @Get('evidence/:id')
  async download(@Req() req: Authenticated, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return this.stream(await this.entries.download(await this.scope(req), id), res);
  }

  private stream(file: Awaited<ReturnType<InventoryEntriesService['download']>>, res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const ext = file.mime === 'application/pdf' ? 'pdf' : file.mime === 'image/png' ? 'png' : 'jpg';
    return new StreamableFile(file.body, { type: file.mime, disposition: 'attachment; filename="comprovante.' + ext + '"' });
  }

  @Post()
  async create(@Req() req: Authenticated, @Body() body: EntryInput) {
    return this.entries.create(await this.scope(req), body);
  }

  @Post('classify')
  async classify(@Req() req: Authenticated, @Body() body: ClassificationInput) {
    return this.entries.classify(await this.scope(req), body);
  }

  @Post(':id/correct')
  async correct(@Req() req: Authenticated, @Param('id') id: string, @Body() body: CorrectionInput) {
    return this.entries.correct(await this.scope(req), id, body);
  }

  @Post(':id/return')
  @RequireModule('finance_inventory_reconcile')
  async returnEntry(@Req() req: Authenticated, @Param('id') id: string, @Body() body: ReturnInput) {
    return this.entries.returnEntry(await this.scope(req), id, body);
  }

  @Post(':id/verify')
  @RequireModule('finance_inventory_reconcile')
  async verify(@Req() req: Authenticated, @Param('id') id: string, @Body() body: VerifyInput) {
    return this.entries.verify(await this.scope(req), id, body);
  }
}
