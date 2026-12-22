// The panel can be closed while a turn runs. The worker keeps what the turn has produced, so a reopened panel shows all of it.

const MAX_TURNS = 5;

export function createTurnRecorder() {
  /** @type {Map<string, { events: object[], seq: number }>} */
  const turns = new Map();
  return {
    /** Returns the number of the event within its turn. */
    record(requestId, event) {
      const turn = turns.get(requestId) ?? { events: [], seq: 0 };
      turns.delete(requestId);
      turns.set(requestId, turn);
      if (turns.size > MAX_TURNS) turns.delete(turns.keys().next().value);
      turn.seq += 1;
      const last = turn.events.at(-1);
      if (event.type === 'delta' && last?.type === 'delta') {
        turn.events[turn.events.length - 1] = { ...last, text: `${last.text || ''}${event.text || ''}` };
      } else {
        turn.events.push(event);
      }
      return turn.seq;
    },
    replay(requestId) {
      const turn = turns.get(requestId);
      return turn ? { events: [...turn.events], seq: turn.seq } : null;
    },
  };
}
