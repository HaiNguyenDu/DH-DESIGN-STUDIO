import { Module } from '@nestjs/common';
import { ProjectsController } from './projects.controller.js';
import { ReviewsController } from './reviews.controller.js';
import { SnapshotsController } from './snapshots.controller.js';
import { WorkspacesController } from './workspaces.controller.js';

@Module({ controllers: [WorkspacesController, ProjectsController, ReviewsController, SnapshotsController] })
export class ApiModule {}
