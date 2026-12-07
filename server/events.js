/** Server-sent events hub: pushes live updates to every open tab of a user. */
export function createEventHub() {
  const clients = new Map()

  function subscribe(userId, res) {
    if (!clients.has(userId)) clients.set(userId, new Set())
    clients.get(userId).add(res)
    const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 25_000)
    res.on('close', () => {
      clearInterval(heartbeat)
      clients.get(userId)?.delete(res)
      if (!clients.get(userId)?.size) clients.delete(userId)
    })
  }

  function publish(userId, event, data) {
    for (const res of clients.get(userId) ?? []) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }

  function broadcast(event, data) {
    for (const userId of clients.keys()) publish(userId, event, data)
  }

  return { subscribe, publish, broadcast }
}
