import { useState } from 'react';
import { useFetcher } from 'react-router';

import {
  ActionToast,
  PageHeader,
  fieldClass,
  labelClass,
  outlineButtonClass,
  primaryButtonClass,
} from '~/components/admin/primitives';
import { convexMutation, convexQuery } from '~/lib/convex.server';
import { OperatorRecipientValidation } from '~/lib/operator';

import { api } from '../../../convex/_generated/api';
import type { Route } from './+types/notifications';

export async function loader() {
  return {
    recipients: await convexQuery(api.operatorRecipients.listOperatorRecipients, {}),
    fallbackEmail: process.env.OPERATOR_EMAIL || null,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData();

  if (formData.get('intent') === 'remove') {
    const email = String(formData.get('email') ?? '');
    const removed = await convexMutation(api.operatorRecipients.removeOperatorRecipient, {
      email,
    });

    return removed
      ? { ok: true as const, message: `Removed ${email}` }
      : { ok: false as const, error: `${email} isn't on the list.` };
  }

  const input = OperatorRecipientValidation.safeParse({ email: formData.get('email') });

  if (!input.success) return { ok: false as const, error: 'Enter a valid email address.' };

  const { email } = input.data;
  const result = await convexMutation(api.operatorRecipients.addOperatorRecipient, {
    email,
    fallbackEmail: process.env.OPERATOR_EMAIL || undefined,
  });

  if (!result.added) {
    return {
      ok: false as const,
      error:
        result.reason === 'full'
          ? `The list is full. Remove a recipient before adding ${email}.`
          : `${email} is already on the list.`,
    };
  }

  return {
    ok: true as const,
    message: result.keptFallback
      ? `Added ${email} and kept ${result.keptFallback}`
      : `Added ${email}`,
  };
}

export default function AdminNotifications({ loaderData }: Route.ComponentProps) {
  const { recipients, fallbackEmail } = loaderData;
  const fetcher = useFetcher<typeof action>({ key: 'notifications' });
  const [email, setEmail] = useState('');
  const busy = fetcher.state !== 'idle';

  return (
    <>
      <PageHeader title='Notifications' />
      <div className='grid gap-6 lg:grid-cols-[360px_1fr]'>
        <fetcher.Form
          method='post'
          className='grid h-fit gap-4 rounded-xl border border-border bg-card p-5'
          onSubmit={() => setEmail('')}
        >
          <input type='hidden' name='intent' value='add' />
          <div>
            <h2 className='text-lg font-medium'>Add a recipient</h2>
            <p className='mt-1 text-sm text-muted-foreground'>
              Each recipient gets their own email for every new Booking, Booker cancellation,
              and refund problem. They don&apos;t need an operator console account.
            </p>
          </div>
          <label className='grid gap-1.5'>
            <span className={labelClass}>Email</span>
            <input
              type='email'
              name='email'
              required
              autoComplete='off'
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={fieldClass}
            />
          </label>
          <button type='submit' disabled={!email.trim() || busy} className={primaryButtonClass}>
            Add recipient
          </button>
        </fetcher.Form>

        <div className='h-fit overflow-hidden rounded-xl border border-border bg-card'>
          <div className='border-b border-border px-5 py-3'>
            <h2 className='text-lg font-medium'>Operator email recipients</h2>
          </div>
          {recipients.length === 0 && (
            <p className='p-10 text-center text-sm text-muted-foreground'>
              {fallbackEmail
                ? `No recipients yet. Operator emails go to ${fallbackEmail} until you add one. Adding one keeps ${fallbackEmail} on the list.`
                : 'No recipients yet. Operator emails are only logged until you add one.'}
            </p>
          )}
          <ul>
            {recipients.map((recipient) => (
              <li
                key={recipient}
                className='flex items-center gap-4 border-b border-border/70 px-5 py-3.5 last:border-0'
              >
                <p className='min-w-0 flex-1 truncate font-medium'>{recipient}</p>
                <fetcher.Form method='post'>
                  <input type='hidden' name='intent' value='remove' />
                  <input type='hidden' name='email' value={recipient} />
                  <button type='submit' disabled={busy} className={outlineButtonClass}>
                    Remove
                  </button>
                </fetcher.Form>
              </li>
            ))}
          </ul>
          {recipients.length > 0 && fallbackEmail && (
            <p className='border-t border-border px-5 py-3 text-xs text-muted-foreground'>
              If you remove every recipient, Operator emails go to {fallbackEmail}.
            </p>
          )}
        </div>
      </div>
      <ActionToast result={fetcher.data} />
    </>
  );
}
