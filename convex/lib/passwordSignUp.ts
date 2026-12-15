import type { ConvexCredentialsUserConfig } from '@convex-dev/auth/providers/ConvexCredentials';
import type { ConvexCredentialsConfig } from '@convex-dev/auth/server';
import type { GenericDataModel } from 'convex/server';
import { ConvexError } from 'convex/values';

type Authorize<DataModel extends GenericDataModel> =
  ConvexCredentialsUserConfig<DataModel>['authorize'];

export const ACCOUNT_EXISTS = 'AccountExists';

// Convex Auth's `signUp` flow checks the password of an account that already exists and
// signs in on a match. Before 0.0.99 it skipped the failed-attempt limit its `signIn` flow
// has, and `auth:signIn` is public, so that was unlimited password guessing against an
// Operator. 0.0.99 added the limit. This still makes `signUp` fail for an email that already
// has a password account, before any password check, so `signIn` is the only way to try a
// password.
export function blockSignUpForExistingAccounts<DataModel extends GenericDataModel>(
  provider: ConvexCredentialsConfig,
  accountExists: (ctx: Parameters<Authorize<DataModel>>[1], email: string) => Promise<boolean>,
) {
  // Convex Auth keeps a credentials provider's real `authorize` under `options`.
  const { options } = provider as unknown as {
    options?: { authorize?: Authorize<DataModel> };
  };
  const authorize = options?.authorize;

  if (!options || typeof authorize !== 'function') {
    throw new Error('Password provider has no authorize function to guard');
  }

  options.authorize = async (params, ctx) => {
    if (params.flow === 'signUp') {
      const email = String(params.email ?? '').trim().toLowerCase();

      if (await accountExists(ctx, email)) throw new ConvexError(ACCOUNT_EXISTS);
    }

    return authorize(params, ctx);
  };

  return provider;
}
