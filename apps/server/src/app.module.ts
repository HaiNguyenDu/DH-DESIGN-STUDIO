import { Module, type DynamicModule } from '@nestjs/common';
import type { StudioCore } from '@studio/core';
import { ApiModule } from './api/api.module.js';
import { CoreModule } from './common/core.module.js';
import type { PortRef } from './common/tokens.js';
import { EventsModule } from './events/events.module.js';

/** App cổng 4317: REST và WS. */
@Module({})
export class AppModule {
  static register(core: StudioCore, port: PortRef): DynamicModule {
    return { module: AppModule, imports: [CoreModule.register(core, port), ApiModule, EventsModule] };
  }
}
