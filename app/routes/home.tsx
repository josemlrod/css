import { Link, redirect } from 'react-router';

import { TOURS_URL } from '~/lib/contact';

// The app has no home page of its own. Bookers who land here, for example from a manage
// link with a missing token, go to the tours page. Development keeps the demo link.
export function loader() {
  if (!import.meta.env.DEV) throw redirect(TOURS_URL);

  return null;
}

export default function Home() {
  return (
    <main className='h-dvh w-dvw flex justify-center items-center'>
      <div className='h-fit flex gap-2'>
        <p className='text-2xl'>Demo tour:</p>
        <Link
          className='text-2xl text-blue-400 underline'
          to='/tour/haunted-hot-spots'
        >
          here
        </Link>
      </div>
    </main>
  );
}
