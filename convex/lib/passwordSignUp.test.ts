import { Password } from '@convex-dev/auth/providers/Password';
import { describe, expect, it, vi } from 'vitest';

import { blockSignUpForExistingAccounts } from './passwordSignUp';

type Authorize = (params: Record<string, unknown>, ctx: never) => Promise<unknown>;

function guarded(accountExists: boolean) {
  // The real provider, so a Convex Auth release that moves `authorize` fails this test.
  const provider = Password();
  const options = (provider as unknown as { options: { authorize: Authorize } }).options;
  const libraryAuthorize = vi.fn(async () => ({ userId: 'user_1' }));
  const exists = vi.fn(async () => accountExists);

  options.authorize = libraryAuthorize;
  blockSignUpForExistingAccounts(provider, exists);

  return { authorize: options.authorize, libraryAuthorize, exists };
}

describe('blockSignUpForExistingAccounts', () => {
  it('rejects sign-up for an existing account before the library checks the password', async () => {
    const { authorize, libraryAuthorize, exists } = guarded(true);

    await expect(
      authorize({ flow: 'signUp', email: ' OPS@example.com ', password: 'guess' }, {} as never),
    ).rejects.toThrow('Account already exists');
    expect(exists).toHaveBeenCalledWith({}, 'ops@example.com');
    expect(libraryAuthorize).not.toHaveBeenCalled();
  });

  it('leaves new sign-ups and the rate-limited sign-in flow to the library', async () => {
    const fresh = guarded(false);
    const existing = guarded(true);

    await fresh.authorize({ flow: 'signUp', email: 'new@example.com' }, {} as never);
    await existing.authorize({ flow: 'signIn', email: 'ops@example.com' }, {} as never);

    expect(fresh.libraryAuthorize).toHaveBeenCalledTimes(1);
    expect(existing.libraryAuthorize).toHaveBeenCalledTimes(1);
    expect(existing.exists).not.toHaveBeenCalled();
  });
});
