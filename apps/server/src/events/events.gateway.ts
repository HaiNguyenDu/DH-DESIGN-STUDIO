import { Inject, UsePipes } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayDisconnect,
  type OnGatewayInit,
} from '@nestjs/websockets';
import { ViewportVisibleSchema, type ServerEvent, type ViewportVisible } from '@studio/contract';
import type { StudioCore } from '@studio/core';
import type { IncomingMessage } from 'node:http';
import type { WebSocket, WebSocketServer as WsServer } from 'ws';
import { wsValidationPipe } from '../common/errors.js';
import { isAllowedUpgrade } from '../common/security.js';
import { PORT_REF, STUDIO_CORE, type PortRef } from '../common/tokens.js';

const OPEN = 1;

/** WS trên cổng app tại `/ws`, tin nhắn dạng `{ event, data }`. Event lạ bị WsAdapter bỏ qua. */
@WebSocketGateway({ path: '/ws' })
@UsePipes(wsValidationPipe)
export class EventsGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer() private readonly server!: WsServer;
  #unsubscribe: (() => void) | undefined;

  constructor(
    @Inject(STUDIO_CORE) private readonly core: StudioCore,
    @Inject(PORT_REF) private readonly port: PortRef,
  ) {}

  afterInit(server: WsServer): void {
    // Chống DNS rebinding cho WS upgrade: kiểm Host và Origin trước khi bắt tay.
    server.options.verifyClient = (info: { origin: string; req: IncomingMessage }, done: (ok: boolean, code?: number, message?: string) => void) => {
      const allowed = isAllowedUpgrade(info.req.headers.host, info.req.headers.origin, this.port.port);
      if (allowed) done(true);
      else done(false, 403, 'Forbidden');
    };
    this.#unsubscribe = this.core.on((event) => this.#broadcast(event));
  }

  @SubscribeMessage('viewport.visible')
  viewportVisible(@MessageBody({ schema: ViewportVisibleSchema }) data: ViewportVisible, @ConnectedSocket() client: WebSocket): void {
    this.core.setViewport(client, data);
  }

  handleDisconnect(client: WebSocket): void {
    this.core.clearViewport(client);
  }

  onModuleDestroy(): void {
    this.#unsubscribe?.();
  }

  #broadcast(event: ServerEvent): void {
    const message = JSON.stringify(event);
    for (const client of this.server.clients) if (client.readyState === OPEN) client.send(message);
  }
}
