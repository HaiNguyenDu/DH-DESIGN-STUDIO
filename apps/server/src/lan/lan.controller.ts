import { Body, Controller, Delete, Get, HttpCode, HttpException, Inject, Post } from '@nestjs/common';
import { LanEnableBodySchema, type LanStatusResponse } from '@studio/contract';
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

  /** Current state plus the LAN IPs the dialog may offer. */
  @Get()
  async status(): Promise<LanStatusResponse> {
    return { ...lanBody(await this.lan.status()), addresses: this.lan.addresses() };
  }

  /** Issues a new session for `project` (`<ws>/<p>`) on `host`, revoking the previous one. */
  @Post()
  @HttpCode(200)
  async enable(@Body() body: unknown): Promise<LanStatusResponse> {
    const parsed = LanEnableBodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      const hostOnly = parsed.error.issues.every((issue) => issue.path[0] === 'host');
      throw hostOnly ? lanError(400, 'LAN_HOST_INVALID') : lanError(404, 'PROJECT_NOT_FOUND');
    }
    const [workspace = '', project = ''] = parsed.data.project.split('/');
    if (!(await loadProject(this.lan.home, workspace, project))) {
      throw lanError(404, 'PROJECT_NOT_FOUND');
    }
    try {
      return lanBody(await this.lan.enable(workspace, project, parsed.data.host));
    } catch (error) {
      if (error instanceof LanServerError) throw lanError(error.code === 'LAN_HOST_INVALID' ? 400 : 503, error.code);
      throw error;
    }
  }

  @Delete()
  async disable(): Promise<LanStatusResponse> {
    await this.lan.disable('off');
    return { enabled: false };
  }
}
