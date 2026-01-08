import { UserSession } from '../types';

const sessions = new Map<string, UserSession>();

export function getSession(telegramId: string): UserSession {
  if (!sessions.has(telegramId)) {
    sessions.set(telegramId, { state: 'idle' });
  }
  return sessions.get(telegramId)!;
}

export function setSession(telegramId: string, session: UserSession): void {
  sessions.set(telegramId, session);
}

export function clearSession(telegramId: string): void {
  sessions.delete(telegramId);
}

export function updateSessionState(telegramId: string, state: string, data?: any): void {
  const session = getSession(telegramId);
  session.state = state;
  if (data !== undefined) {
    session.data = { ...(session.data || {}), ...data };
  }
  setSession(telegramId, session);
}


