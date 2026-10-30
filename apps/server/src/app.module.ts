import { Module, type DynamicModule } from '@nestjs/common';
import type { StudioCore } from '@studio/core';
import { ApiModule } from './api/api.module.js';
import { CoreModule } from './common/core.module.js';
import { LAN_SERVER, type PortRef } from './common/tokens.js';
import { EventsModule } from './events/events.module.js';
import { LanController } from './lan/lan.controller.js';
import type { LanServer } from './lan/lan-server.js';

/** App cổng 4317: REST và WS. */
@Module({})
export class AppModule {
  static register(core: StudioCore, port: PortRef, lan: LanServer): DynamicModule {
    return {
      module: AppModule,
      imports: [CoreModule.register(core, port), ApiModule, EventsModule],
      controllers: [LanController],
      providers: [{ provide: LAN_SERVER, useValue: lan }],
    };
  }
}
