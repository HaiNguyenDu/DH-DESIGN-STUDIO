import { Module, type DynamicModule } from '@nestjs/common';
import type { StudioCore } from '@studio/core';
import { PORT_REF, STUDIO_CORE, type PortRef } from './tokens.js';

/** Đưa lõi (tạo ngoài Nest) vào container bằng `useValue`. */
@Module({})
export class CoreModule {
  static register(core: StudioCore, port: PortRef): DynamicModule {
    return {
      module: CoreModule,
      global: true,
      providers: [
        { provide: STUDIO_CORE, useValue: core },
        { provide: PORT_REF, useValue: port },
      ],
      exports: [STUDIO_CORE, PORT_REF],
    };
  }
}
