import { randomBytes, timingSafeEqual } from "node:crypto";
import { WebSocketServer } from "ws";
import {
  heartbeatMs,
  rescheduleSocketPath,
  signRescheduleChallenge,
} from "../../../shared/reschedule-connection.mjs";

export function attachRescheduleSocket(
  server,
  { installation, key, getDispatcher },
) {
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 16 * 1024,
    perMessageDeflate: false,
  });
  const upgrade = (request, socket, head) => {
    if (request.url !== rescheduleSocketPath) return socket.destroy();
    sockets.handleUpgrade(request, socket, head, (ws) =>
      sockets.emit("connection", ws),
    );
  };
  server.on("upgrade", upgrade);
  sockets.on("connection", (socket) => {
    const nonce = randomBytes(32).toString("base64url");
    let connection,
      authenticating = false;
    let last = Date.now();
    const send = (type, value) => socket.send(JSON.stringify({ type, value }));
    const timer = setInterval(() => {
      if (Date.now() - last > (connection ? heartbeatMs * 3 : heartbeatMs))
        socket.terminate();
    }, 5000);
    timer.unref();
    socket.on("close", () => {
      clearInterval(timer);
      connection?.close();
    });
    socket.on("error", () => socket.terminate());
    socket.on("message", async (raw) => {
      try {
        const { type, value } = JSON.parse(raw);
        if (!connection) {
          const expected = signRescheduleChallenge(key, installation, nonce);
          if (
            authenticating ||
            type !== "authenticate" ||
            value?.installation !== installation ||
            typeof value.signature !== "string" ||
            Buffer.byteLength(value.signature) !== expected.length ||
            !timingSafeEqual(
              Buffer.from(value.signature),
              Buffer.from(expected),
            )
          )
            throw Error("Enrollment denied");
          authenticating = true;
          const dispatcher = await getDispatcher();
          if (socket.readyState !== 1) return;
          connection = dispatcher.connect((job) => send("move", job));
          last = Date.now();
          send("authenticated");
          await connection.ready;
        } else if (type === "heartbeat") {
          last = Date.now();
          connection.heartbeat();
          send("heartbeat");
        } else if (type === "outcome") {
          await connection.outcome(value);
        } else throw Error("Invalid bridge frame");
      } catch {
        socket.close(1008);
      }
    });
    send("challenge", nonce);
  });
  return {
    close() {
      server.off("upgrade", upgrade);
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
    },
  };
}
