import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from 'react-router';

import {
  SUPPORT_EMAIL,
  SUPPORT_PHONE,
  SUPPORT_PHONE_HREF,
  TOURS_URL,
} from '~/lib/contact';
import { securityHeaders } from '~/lib/security-headers.server';

import type { Route } from './+types/root';
import './app.css';

export const middleware: Route.MiddlewareFunction[] = [securityHeaders];

export const links: Route.LinksFunction = () => [
  {
    rel: 'icon',
    type: 'image/png',
    sizes: '32x32',
    href: '/cropped-icon-32x32.png',
  },
  {
    rel: 'icon',
    type: 'image/png',
    sizes: '192x192',
    href: '/cropped-icon-192x192.png',
  },
  {
    rel: 'apple-touch-icon',
    sizes: '192x192',
    href: '/cropped-icon-192x192.png',
  },
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang='en'>
      <head>
        <meta charSet='utf-8' />
        <meta name='viewport' content='width=device-width, initial-scale=1' />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let message = 'Something went wrong';
  let details =
    "We couldn't load this page. If you just paid, check your email for a confirmation before trying again.";
  let stack: string | undefined;

  if (isRouteErrorResponse(error) && error.status === 404) {
    message = 'Page not found';
    details = "This page doesn't exist, or the link is incomplete.";
  } else if (import.meta.env.DEV && error && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <main className='mx-auto max-w-2xl px-4 py-16'>
      <h1 className='text-2xl font-medium tracking-tight'>{message}</h1>
      <p className='mt-2 text-base text-muted-foreground'>{details}</p>
      <p className='mt-6 text-base'>
        <a className='font-medium underline' href={TOURS_URL}>
          Browse our tours
        </a>
      </p>
      <p className='mt-2 text-sm text-muted-foreground'>
        Need help? Email{' '}
        <a className='underline' href={`mailto:${SUPPORT_EMAIL}`}>
          {SUPPORT_EMAIL}
        </a>{' '}
        or call{' '}
        <a className='underline' href={SUPPORT_PHONE_HREF}>
          {SUPPORT_PHONE}
        </a>
        .
      </p>
      {stack && (
        <pre className='w-full p-4 overflow-x-auto'>
          <code>{stack}</code>
        </pre>
      )}
    </main>
  );
}
