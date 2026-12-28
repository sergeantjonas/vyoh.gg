import { HttpError } from '@/lib/http-error';
import { useQuery } from '@tanstack/react-query';
import type { LolAccount, ObjectiveParticipation } from '@vyoh/shared';

import { API_URL } from '@/lib/api-url';

async function fetchObjectiveParticipation(
  account: LolAccount,
  count: number,
): Promise<ObjectiveParticipation> {
  const url = new URL(
    `${API_URL}/lol/summoners/${encodeURIComponent(account.region)}/${encodeURIComponent(account.gameName)}/${encodeURIComponent(account.tagLine)}/objective-participation`,
  );
  url.searchParams.set('count', String(count));

  const res = await fetch(url);
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { message?: string };
      if (typeof body?.message === 'string') message = body.message;
    } catch {
      // not JSON — keep fallback
    }
    throw new HttpError(res.status, message);
  }
  return res.json() as Promise<ObjectiveParticipation>;
}

export function useObjectiveParticipation(account: LolAccount | undefined, count = 200) {
  return useQuery({
    queryKey: [
      'lol',
      'objective-participation',
      account?.region,
      account?.gameName,
      account?.tagLine,
      count,
    ],
    queryFn: () => {
      if (!account) throw new Error('No account');
      return fetchObjectiveParticipation(account, count);
    },
    enabled: account !== undefined,
  });
}
