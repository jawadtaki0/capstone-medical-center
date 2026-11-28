import {
  heartbeatMs,
  rescheduleSocketPath,
  signRescheduleChallenge,
} from "../../../shared/reschedule-connection.mjs";

export function startRescheduleConnection({ url, installation, key, process }) {
  const target = new URL(url);
  if (
    target.pathname !== rescheduleSocketPath ||
    target.username ||
    target.password ||
    target.search ||
    target.hash ||
    !(
      target.protocol === "wss:" ||
      (target.protocol === "ws:" && target.hostname === "127.0.0.1")
    )
  )
    throw Error("Invalid reschedule bridge URL");
  let socket,
    timer,
    reconnect,
    stopped = false;
  let delay = 1000;
  function connect() {
    const current = new WebSocket(target);
    socket = current;
    let authenticated = false,
      last = Date.now();
    const send = (type, value) => current.send(JSON.stringify({ type, value }));
    timer = setInterval(() => {
      if (Date.now() - last >= heartbeatMs * 3) current.close();
      else if (authenticated && current.readyState === WebSocket.OPEN)
        send("heartbeat");
    }, heartbeatMs);
    timer.unref();
    current.addEventListener("message", async ({ data }) => {
      try {
        const { type, value } = JSON.parse(data);
        if (
          type === "challenge" &&
          !authenticated &&
          /^[A-Za-z0-9_-]{43}$/.test(value)
        ) {
          send("authenticate", {
            installation,
            signature: signRescheduleChallenge(key, installation, value),
          });
        } else if (type === "authenticated" && !authenticated) {
          authenticated = true;
          delay = 1000;
        } else if (authenticated && type === "move") {
          const outcome = await process(value);
          if (current.readyState === WebSocket.OPEN) send("outcome", outcome);
        } else if (!authenticated || type !== "heartbeat")
          throw Error("Invalid relay frame");
        last = Date.now();
      } catch {
        current.close();
      }
    });
    current.addEventListener("error", () => {
      if (current.readyState === WebSocket.OPEN) current.close();
    });
    current.addEventListener("close", () => {
      clearInterval(timer);
      if (stopped) return;
      reconnect = setTimeout(connect, delay);
      reconnect.unref();
      delay = Math.min(delay * 2, 30_000);
    });
  }
  connect();
  return {
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      clearTimeout(reconnect);
      socket?.close();
    },
  };
}
