import { redirect } from 'react-router';

import { convexAuthAction } from '~/lib/convex.server';
import {
  getOperatorSession,
  serializeOperatorSession,
} from '~/lib/operator-session.server';

import { api } from '../../../convex/_generated/api';
import type { Route } from './+types/logout';

export function loader() {
  return redirect('/admin');
}

export async function action({ request }: Route.ActionArgs) {
  // Refreshes an expired JWT first. This route sits outside requireOperator, and sign-out
  // with a stale JWT would leave the Convex session and its refresh token alive.
  const { tokens } = await getOperatorSession(request);

  // Ends the Convex Auth session too, so a copied cookie stops working.
  if (tokens) {
    await convexAuthAction(api.auth.signOut, {}, tokens.token).catch((error) =>
      console.error('Could not end the Operator session in Convex', error),
    );
  }

  return redirect('/admin/login', {
    headers: { 'Set-Cookie': await serializeOperatorSession(null) },
  });
}
