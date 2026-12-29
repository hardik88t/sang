import { DurableObject } from 'cloudflare:workers';
import { CLOSE, PING, PONG, type UserEvent } from '@sang/protocol';
import type { Env } from '../core/env.ts';

/** One per account: passes events on to that person's open pages. It keeps nothing. */
export class UserChannel extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  override async fetch(request: Request): Promise<Response> {
    const { 0: page, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours);
    ours.serializeAttachment(request.headers.get('x-sang-session') ?? '');
    return new Response(null, { status: 101, webSocket: page });
  }

  tell(event: UserEvent) {
    const frame = JSON.stringify(event);
    for (const ws of this.ctx.getWebSockets()) if (ws.readyState === WebSocket.OPEN) ws.send(frame);
  }

  /** Signed out: everywhere, or in one session. */
  endSockets(session?: string) {
    for (const ws of this.ctx.getWebSockets()) {
      if (!session || ws.deserializeAttachment() === session) ws.close(CLOSE.signedOut, 'Signed out');
    }
  }

  override webSocketMessage() {}
}
