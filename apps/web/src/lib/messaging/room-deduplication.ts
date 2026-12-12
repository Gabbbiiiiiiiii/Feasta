export type ParticipantRoomCandidate = {
  id: string;
  participantKey: string;
  lastMessage: string;
  lastMessageAt: string;
};

function compareRoomRecency(
  left: Pick<ParticipantRoomCandidate, "id" | "lastMessageAt">,
  right: Pick<ParticipantRoomCandidate, "id" | "lastMessageAt">,
): number {
  const leftTime = new Date(left.lastMessageAt).getTime();
  const rightTime = new Date(right.lastMessageAt).getTime();
  const normalizedLeft = Number.isFinite(leftTime) ? leftTime : 0;
  const normalizedRight = Number.isFinite(rightTime) ? rightTime : 0;

  if (normalizedRight !== normalizedLeft) {
    return normalizedRight - normalizedLeft;
  }

  return right.id.localeCompare(left.id);
}

/**
 * Keeps at most one conversation per participant pair (newest room with
 * messages first, falling back to newest empty room), ordered newest-first.
 */
export function deduplicateChatRoomsByParticipant<
  T extends ParticipantRoomCandidate,
>(entries: readonly T[]): T[] {
  const groups = new Map<string, T[]>();

  for (const entry of entries) {
    const key = entry.participantKey.trim() || `room::${entry.id}`;
    const existing = groups.get(key);
    if (existing) {
      existing.push(entry);
    } else {
      groups.set(key, [entry]);
    }
  }

  const primary: T[] = [];

  for (const group of groups.values()) {
    if (group.length === 1) {
      primary.push(group[0]);
      continue;
    }

    const withMessages = group.filter(
      (room) => room.lastMessage.trim().length > 0,
    );
    const pool = withMessages.length > 0 ? [...withMessages] : [...group];
    pool.sort(compareRoomRecency);
    primary.push(pool[0]);
  }

  primary.sort(compareRoomRecency);
  return primary;
}
