import type { IncomingMessage, Server as HttpServer } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer } from 'ws'

export const WEBSOCKET_PATH = '/boswell-ws'

type ClientMessage = {
  type?: unknown
  [key: string]: unknown
}

function sendJson(socket: WebSocket, payload: Record<string, unknown>): void {
  if (socket.readyState !== WebSocket.OPEN) return
  socket.send(JSON.stringify(payload))
}

function parseMessage(raw: Buffer | ArrayBuffer | Buffer[]): ClientMessage | null {
  try {
    const text = Buffer.isBuffer(raw)
      ? raw.toString('utf8')
      : Array.isArray(raw)
        ? Buffer.concat(raw).toString('utf8')
        : Buffer.from(raw).toString('utf8')
    const parsed: unknown = JSON.parse(text)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as ClientMessage
      : null
  } catch {
    return null
  }
}

/**
 * Attaches the realtime endpoint to the same HTTP server as Express.
 * HTTP routes continue to be handled by app.ts; only /boswell-ws is upgraded.
 */
export function attachWebSocketServer(server: HttpServer): { close: () => Promise<void> } {
  const webSocketServer = new WebSocketServer({ noServer: true })

  const handleUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const host = request.headers.host ?? 'localhost'
    const url = new URL(request.url ?? '/', `http://${host}`)
    if (url.pathname !== WEBSOCKET_PATH) {
      socket.destroy()
      return
    }

    webSocketServer.handleUpgrade(request, socket, head, (client) => {
      webSocketServer.emit('connection', client, request)
    })
  }

  server.on('upgrade', handleUpgrade)

  webSocketServer.on('connection', (socket) => {
    sendJson(socket, {
      type: 'connected',
      path: WEBSOCKET_PATH,
      timestamp: new Date().toISOString(),
    })

    socket.on('message', (raw) => {
      const message = parseMessage(raw)
      if (!message) {
        sendJson(socket, { type: 'error', message: 'Message must be a JSON object' })
        return
      }

      if (message.type === 'ping') {
        sendJson(socket, { type: 'pong', timestamp: new Date().toISOString() })
        return
      }

      // Echo is intentionally small and useful for checking the connection
      // before wiring it to notification events.
      sendJson(socket, {
        type: 'echo',
        payload: message,
        timestamp: new Date().toISOString(),
      })
    })
  })

  return {
    close: async () => {
      server.off('upgrade', handleUpgrade)
      for (const client of webSocketServer.clients) client.terminate()
      await new Promise<void>((resolve, reject) => {
        webSocketServer.close((error) => error ? reject(error) : resolve())
      })
    },
  }
}
