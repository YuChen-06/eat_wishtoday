export type Profile = { id: string; nickname: string; schoolId: string; defaultCampusId: string | null; schoolIdentityProvider: 'henau' | null; adminAccess: boolean };
export const isProfileForSchool = (profile: Profile, schoolId: string) => profile.schoolId === schoolId;

export async function readAccount(signal?: AbortSignal): Promise<Profile | null> {
  const response = await fetch('/api/auth/get-session', { credentials: 'same-origin', signal });
  if (!response.ok) throw new Error('暂时无法读取会话');
  const session = await response.json();
  if (!session?.user) return null;
  const profileResponse = await fetch('/api/v1/me', { credentials: 'same-origin', signal });
  if (profileResponse.status === 401) return null;
  if (!profileResponse.ok) throw new Error('暂时无法读取账号资料');
  return await profileResponse.json() as Profile;
}
