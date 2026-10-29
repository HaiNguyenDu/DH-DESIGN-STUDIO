import { Body, Controller, Get, Inject, Param, Post, UsePipes } from '@nestjs/common';
import {
  CreateProjectBodySchema,
  CreateWorkspaceBodySchema,
  WorkspaceParamsSchema,
  type CreateProjectBody,
  type CreateWorkspaceBody,
} from '@studio/contract';
import type { StudioCore } from '@studio/core';
import { httpValidationPipe } from '../common/errors.js';
import { STUDIO_CORE } from '../common/tokens.js';

@UsePipes(httpValidationPipe)
@Controller('api/workspaces')
export class WorkspacesController {
  constructor(@Inject(STUDIO_CORE) private readonly core: StudioCore) {}

  @Get()
  list() {
    return this.core.listWorkspaces();
  }

  @Post()
  create(@Body({ schema: CreateWorkspaceBodySchema }) body: CreateWorkspaceBody) {
    return this.core.createWorkspace(body);
  }

  @Get(':ws/projects')
  listProjects(@Param({ schema: WorkspaceParamsSchema }) params: { ws: string }) {
    return this.core.listProjects(params.ws);
  }

  @Post(':ws/projects')
  createProject(@Param({ schema: WorkspaceParamsSchema }) params: { ws: string }, @Body({ schema: CreateProjectBodySchema }) body: CreateProjectBody) {
    return this.core.createProject(params.ws, body);
  }
}
