export function createRescheduleDispatcher(
  queue,
  clock = () => new Date(),
  onOutcome,
  onReconnect,
) {
  let active,
    lastObserved = null,
    offlineSince = null,
    connectedAt = null;
  let serial = Promise.resolve();
  function schedule(action) {
    const work = serial.then(action);
    serial = work.catch(() => {});
    return work;
  }
  async function dispatch(connection) {
    if (!connection || active !== connection || connection.inFlight) return;
    const item = await queue.dispatchNext();
    if (item && active === connection) {
      connection.inFlight = item.id;
      await connection.send(item);
    }
  }
  return {
    wake() {
      return schedule(() => dispatch(active));
    },
    async status() {
      const now = clock();
      const saved = !lastObserved && (await queue.readPresence?.());
      const observed = lastObserved ?? saved?.lastObserved ?? null;
      const since = active
        ? connectedAt
        : (offlineSince ?? saved?.offlineSince ?? observed);
      return {
        ...(await queue.status()),
        staff: active ? "online" : observed ? "offline" : "unknown",
        since,
        durationMs: since ? +now - +since : null,
        lastObserved: observed,
      };
    },
    connect(send) {
      if (active) throw Error("Staff authority already connected");
      const connection = { send };
      active = connection;
      connectedAt = lastObserved = clock();
      offlineSince = null;
      const observe = () => queue.observePresence?.(lastObserved, offlineSince);
      void schedule(observe).catch(() => {});
      return {
        ready: schedule(() => {
          void onReconnect?.().catch(() => {});
          return dispatch(connection);
        }),
        heartbeat() {
          if (active !== connection) return;
          lastObserved = clock();
          void schedule(observe).catch(() => {});
        },
        outcome(outcome) {
          return schedule(async () => {
            if (active !== connection || outcome.id !== connection.inFlight)
              throw Error("Unexpected Staff outcome");
            if (await queue.finish(outcome))
              void onOutcome?.(outcome.id).catch(() => {});
            connection.inFlight = null;
            await dispatch(connection);
          });
        },
        close() {
          if (active !== connection) return;
          offlineSince = clock();
          active = null;
          void schedule(observe).catch(() => {});
        },
      };
    },
  };
}
