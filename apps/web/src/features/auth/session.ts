import { apiDelete, apiFetch, startApiSession } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';

export type Session = components['schemas']['CurrentSession'];
export type Credentials = components['schemas']['Credentials'];

export const roleLabel: Record<Session['role'], string> = {
  admin: '管理员', designer: '设计师', reviewer: '审核员', viewer: '只读成员',
};

export const studioRoleLabel = { admin: '运营主管', designer: '普通运营' };

export function isSharedStudio(session: Session) {
  return session.tenant.slug === 'studio';
}

export function canPreviewVideo(session: Session) {
  return session.permissions.includes(isSharedStudio(session) ? 'view' : 'download');
}

export function getSession(signal: AbortSignal): Promise<Session> {
  return apiFetch('/me', { signal });
}

export async function signIn(credentials: Credentials): Promise<Session> {
  const session = await apiFetch<Session>('/sessions', {
    method: 'POST', headers: { 'X-Studio-Login': '1' }, body: JSON.stringify(credentials),
  });
  startApiSession();
  return session;
}

export function signOut(session: Session): Promise<void> {
  return apiDelete('/sessions/current', session.csrf_token);
}
