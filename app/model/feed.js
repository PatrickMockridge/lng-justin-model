/**
 * A newer complete snapshot replaces both the snapshot and connection state.
 * A repeated snapshot may carry a new connection state (for example stale).
 * An older snapshot is ignored entirely.
 */
export function acceptFeedUpdate(current, message) {
  const incoming = message?.snapshot;
  if (!incoming) return current;
  if (!current.snapshot || incoming.sequence > current.snapshot.sequence) {
    return { snapshot: incoming, connection: message.connection };
  }
  if (incoming.sequence === current.snapshot.sequence) {
    return { snapshot: current.snapshot, connection: message.connection };
  }
  return current;
}
