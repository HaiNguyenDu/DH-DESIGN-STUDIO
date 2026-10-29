import { Module, type DynamicModule } from '@nestjs/common';
import type { StudioCore } from '@studio/core';
import { CoreModule } from '../common/core.module.js';
import type { PortRef } from '../common/tokens.js';
import { FrameOriginController } from './frame-origin.controller.js';

/** App cổng 4318: frame origin. */
@Module({ controllers: [FrameOriginController] })
export class FrameAppModule {
  static register(core: StudioCore, port: PortRef): DynamicModule {
    return { module: FrameAppModule, imports: [CoreModule.register(core, port)] };
  }
}
