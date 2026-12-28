import type { LolAccount } from '@vyoh/shared';
import { useMe } from '@/identity/use-me';
import { findAccountBySlug } from '@/lol/_shared/account/find-account-by-slug';

export function useAccountFromSlug(slug: string): LolAccount | undefined {
  const me = useMe();
  return findAccountBySlug(me.data?.lol, slug);
}
