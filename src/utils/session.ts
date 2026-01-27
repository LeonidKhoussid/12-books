import { UserSession } from '../types';

const sessions = new Map<string, UserSession & { lastAccess: number }>();

// Cleanup old sessions every 30 minutes (sessions older than 1 hour)
setInterval(() => {
  const now = Date.now();
  const MAX_SESSION_AGE = 60 * 60 * 1000; // 1 hour
  const keysToDelete: string[] = [];
  
  sessions.forEach((session, key) => {
    if (now - session.lastAccess > MAX_SESSION_AGE) {
      keysToDelete.push(key);
    }
  });
  
  keysToDelete.forEach(key => sessions.delete(key));
}, 30 * 60 * 1000); // Run every 30 minutes

export function getSession(telegramId: string): UserSession {
  if (!sessions.has(telegramId)) {
    sessions.set(telegramId, { state: 'idle', lastAccess: Date.now() });
  } else {
    // Update last access time
    const session = sessions.get(telegramId)!;
    session.lastAccess = Date.now();
  }
  const { lastAccess, ...session } = sessions.get(telegramId)!;
  return session;
}

export function setSession(telegramId: string, session: UserSession): void {
  sessions.set(telegramId, { ...session, lastAccess: Date.now() });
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


