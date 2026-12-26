import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="board">
      <section className="quiet">
        <h1>There is no search here.</h1>
        <p>The link may be cut short.</p>
        <Link href="/">See the latest searches</Link>
      </section>
    </main>
  );
}
