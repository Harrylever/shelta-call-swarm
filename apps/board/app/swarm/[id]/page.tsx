export default async function SwarmPage({ params }: PageProps<'/swarm/[id]'>) {
  const { id } = await params;
  return (
    <main>
      <h1>Swarm {id}</h1>
      <p>The live board isn’t connected yet.</p>
    </main>
  );
}
