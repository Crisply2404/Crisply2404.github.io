import { DurableObject } from 'cloudflare:workers';
import { z } from 'zod';
import { gardenLimits, gardenProgress, speechCharacterLimit, speechDuration, speechRange, speechSendInterval,
  type GardenContent, type GardenEntry } from '../../src/presence-rules';

interface Env {
  LOBBY: DurableObjectNamespace<PresenceLobby>;
  ALLOWED_ORIGINS: string;
  // 上传花园内容用的口令，用 `wrangler secret put GARDEN_ADMIN_TOKEN` 设置；没设置时上传一律拒绝。
  GARDEN_ADMIN_TOKEN?: string;
}

const position = z.number().min(-100000).max(100000);
const velocity = z.number().min(-100).max(100);
const stateSchema = z.object({
  type: z.literal('state'),
  avatar: z.object({ x: position, y: position, z: position, vx: velocity, vy: velocity, vz: velocity }),
});
const joinSchema = z.object({ type: z.literal('join'), id: z.uuid() });
const speechSchema = z.object({ type: z.literal('speech'), text: z.string().trim().min(1).max(speechCharacterLimit) });
const gardenOpenSchema = z.object({ type: z.literal('garden-open') });
const guestbookSchema = z.object({ type: z.literal('guestbook'), text: z.string().trim().min(1).max(gardenLimits.guestbookText) });
const messageSchema = z.discriminatedUnion('type', [stateSchema, joinSchema, speechSchema, gardenOpenSchema, guestbookSchema]);
const contentSchema = z.object({
  letter: z.string().max(gardenLimits.letter),
  memories: z.array(z.object({
    title: z.string().max(80), text: z.string().max(gardenLimits.memoryText), image: z.url().optional(),
  })).max(gardenLimits.memories),
});
type Avatar = z.infer<typeof stateSchema>['avatar'] & { id: string };
// garden 是这颗球走到了哪一步（见 gardenProgress），fall 是在井上看到它往下掉的次数，lastY 是上一次报来的高度。
interface Connection {
  id?: string; avatar?: Avatar; tokens: number; tokenUpdatedAt: number; lastSpeechAt?: number; closed: boolean;
  garden?: number; fall?: number; lastY?: number; lastGuestbookAt?: number;
}
const emptyContent: GardenContent = { letter: '', memories: [] };

export class PresenceLobby extends DurableObject<Env> {
  public async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === '/health') {
      return Response.json({ status: 'ok', visitors: this.avatars().length });
    }
    if (path === '/garden/content') return this.uploadGarden(request);
    if (this.ctx.getWebSockets().length >= 100) return new Response('Lobby is full', { status: 503 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ tokens: 10, tokenUpdatedAt: Date.now(), closed: false } satisfies Connection);
    // features 告诉网页这个服务器认得哪些消息；旧服务器没有它，网页就不发花园的消息。
    pair[1].send(JSON.stringify({ type: 'snapshot', avatars: this.avatars(), features: ['garden'] }));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  public async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== 'string' || raw.length > 2048) {
      socket.close(1009, 'Message exceeds the limit');
      return;
    }
    const message = messageSchema.parse(JSON.parse(raw));
    const connection = socket.deserializeAttachment() as Connection;
    if (connection.closed) return;
    if (message.type === 'join') {
      if (connection.id) throw new Error('Connection has already joined');
      if (this.ctx.getWebSockets().some((peer) => peer !== socket && (peer.deserializeAttachment() as Connection).id === message.id)) {
        socket.close(1008, 'Visitor identity is already connected');
        return;
      }
      connection.id = message.id;
      socket.serializeAttachment(connection);
      return;
    }
    if (!connection.id) throw new Error('Visitor must join before publishing');
    const now = Date.now();
    if (message.type === 'speech') {
      if (!connection.avatar || now - (connection.lastSpeechAt ?? 0) < speechSendInterval) return;
      connection.lastSpeechAt = now;
      socket.serializeAttachment(connection);
      const speech = JSON.stringify({ type: 'speech', id: connection.id, text: message.text, durationMs: speechDuration });
      for (const peer of this.ctx.getWebSockets()) {
        const recipient = peer.deserializeAttachment() as Connection;
        if (peer === socket || peer.readyState !== WebSocket.OPEN || !recipient.avatar || recipient.closed) continue;
        const distance = Math.hypot(connection.avatar.x - recipient.avatar.x, connection.avatar.y - recipient.avatar.y,
          connection.avatar.z - recipient.avatar.z);
        if (distance <= speechRange) peer.send(speech);
      }
      return;
    }
    if (message.type === 'garden-open') {
      if (connection.garden !== 3) { socket.send(JSON.stringify({ type: 'garden-closed' })); return; }
      const [content, guestbook] = await Promise.all([
        this.ctx.storage.get<GardenContent>('garden:content'), this.ctx.storage.get<GardenEntry[]>('garden:guestbook')]);
      socket.send(JSON.stringify({ type: 'garden', content: content ?? emptyContent, guestbook: guestbook ?? [] }));
      return;
    }
    if (message.type === 'guestbook') {
      if (connection.garden !== 3 || now - (connection.lastGuestbookAt ?? 0) < gardenLimits.guestbookInterval) return;
      connection.lastGuestbookAt = now;
      socket.serializeAttachment(connection);
      const entry: GardenEntry = { text: message.text, at: now };
      const guestbook = [...(await this.ctx.storage.get<GardenEntry[]>('garden:guestbook') ?? []), entry].slice(-gardenLimits.guestbookEntries);
      await this.ctx.storage.put('garden:guestbook', guestbook);
      const text = JSON.stringify({ type: 'guestbook-entry', entry });
      for (const peer of this.ctx.getWebSockets()) {
        if (peer.readyState === WebSocket.OPEN && (peer.deserializeAttachment() as Connection).garden === 3) peer.send(text);
      }
      return;
    }
    connection.tokens = Math.min(10, connection.tokens + (now - connection.tokenUpdatedAt) / 100);
    connection.tokenUpdatedAt = now;
    if (connection.tokens < 1) {
      this.remove(socket);
      socket.close(1008, 'Position update rate exceeds the limit');
      return;
    }
    connection.tokens -= 1;
    const { x, y, z: depth } = message.avatar;
    const progress = gardenProgress(connection.garden ?? 0, connection.fall ?? 0, connection.lastY, x, y, depth);
    connection.garden = progress.stage; connection.fall = progress.fall; connection.lastY = y;
    connection.avatar = { id: connection.id, ...message.avatar };
    socket.serializeAttachment(connection);
    this.broadcast({ type: 'state', avatar: connection.avatar }, socket);
  }

  public webSocketClose(socket: WebSocket): void { this.remove(socket); }
  public webSocketError(socket: WebSocket): void { this.remove(socket); }

  // 站长上传花园里的信和回忆：PUT /garden/content，带上口令，正文是 { letter, memories }。
  private async uploadGarden(request: Request): Promise<Response> {
    const token = this.env.GARDEN_ADMIN_TOKEN;
    if (request.method !== 'PUT') return new Response(null, { status: 405 });
    if (!token || request.headers.get('Authorization') !== `Bearer ${token}`) return new Response(null, { status: 401 });
    const body = await request.text();
    if (body.length > 262144) return new Response('Content exceeds the limit', { status: 413 });
    const parsed = contentSchema.safeParse(JSON.parse(body));
    if (!parsed.success) return Response.json({ error: parsed.error.issues }, { status: 400 });
    await this.ctx.storage.put('garden:content', parsed.data);
    return Response.json({ letter: parsed.data.letter.length, memories: parsed.data.memories.length });
  }

  private avatars(): Avatar[] {
    return this.ctx.getWebSockets().flatMap((socket) => {
      const connection = socket.deserializeAttachment() as Connection;
      return connection.avatar && !connection.closed ? [connection.avatar] : [];
    });
  }

  private remove(socket: WebSocket): void {
    const connection = socket.deserializeAttachment() as Connection;
    if (connection.closed) return;
    connection.closed = true;
    socket.serializeAttachment(connection);
    if (connection.id) this.broadcast({ type: 'leave', id: connection.id }, socket);
  }

  private broadcast(message: object, excluded: WebSocket): void {
    const text = JSON.stringify(message);
    for (const peer of this.ctx.getWebSockets()) {
      if (peer !== excluded && peer.readyState === WebSocket.OPEN) peer.send(text);
    }
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Response> | Response {
    const path = new URL(request.url).pathname;
    if (path === '/garden/content') return env.LOBBY.getByName('public-lobby').fetch(request);
    if (request.method !== 'GET') return new Response(null, { status: 405 });
    if (path === '/health') return env.LOBBY.getByName('public-lobby').fetch(request);
    if (path !== '/lobby') return new Response(null, { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response(null, { status: 426 });
    const origins = env.ALLOWED_ORIGINS.split(',');
    if (!origins.includes(request.headers.get('Origin') ?? '')) return new Response(null, { status: 403 });
    return env.LOBBY.getByName('public-lobby').fetch(request);
  },
} satisfies ExportedHandler<Env>;
