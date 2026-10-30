import { Body, Controller, Delete, Get, HttpCode, HttpException, Inject, Post } from '@nestjs/common';
import { LAN_SERVER } from '../common/tokens.js';
import { lanBody } from './lan-app.js';
import { loadProject } from './lan-project.js';
import { LanServer, LanServerError } from './lan-server.js';

/** Errors keep the LAN API contract body `{ code }`. */
const lanError = (statusCode: number, code: string) => new HttpException({ code }, statusCode);

/** Control endpoint for LAN viewing; it exists only on the local 127.0.0.1 listener. */
@Controller('api/lan')
export class LanController {
  constructor(@Inject(LAN_SERVER) private readonly lan: LanServer) {}

  @Get()
  async status() {
    return lanBody(await this.lan.status());
  }

  /** Issues a new session for the project, revoking the previous one. */
  @Post()
  @HttpCode(200)
  async enable(@Body() body: { workspace?: unknown; project?: unknown } | undefined) {
    const workspace = typeof body?.workspace === 'string' ? body.workspace : '';
    const project = typeof body?.project === 'string' ? body.project : '';
    if (!(await loadProject(this.lan.home, workspace, project))) {
      throw lanError(404, 'PROJECT_NOT_FOUND');
    }
    try {
      return lanBody(await this.lan.enable(workspace, project));
    } catch (error) {
      if (error instanceof LanServerError) throw lanError(503, error.code);
      throw error;
    }
  }

  @Delete()
  async disable() {
    await this.lan.disable();
    return { enabled: false };
  }
}
