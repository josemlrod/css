import { data } from 'react-router';

export async function loader({ request }: { request: Request }) {
  const url = new URL(request.url);

  if (
    url.pathname.startsWith('/.well-known/') ||
    url.pathname === '/robots.txt' ||
    url.pathname === '/favicon.ico'
  ) {
    throw data(null, { status: 404 });
  }

  throw data('Not Found', {
    status: 404,
    statusText: 'The requested page could not be found.',
  });
}

// With a component this is a page route, so the 404 thrown above renders the root error
// page. Without one it is a resource route and visitors get the raw text "Not Found".
export default function NotFound() {
  return null;
}
