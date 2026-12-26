'use client';

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="board">
      <section className="quiet">
        <h1>The call service isn’t answering.</h1>
        <p>Any calls in progress carry on without this page.</p>
        <button onClick={() => retry()}>Try again</button>
      </section>
    </main>
  );
}
