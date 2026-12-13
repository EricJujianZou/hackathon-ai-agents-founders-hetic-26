import { RunView } from "@/components/RunView";

// /runs/[id]: Pick activity, Review or Slide, chosen on the client from
// Run.status. The repo link is read here so it reaches the client as a prop.
export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const repoUrl = process.env.NEXT_PUBLIC_REPO_URL?.trim() || null;
  return <RunView id={id} repoUrl={repoUrl} />;
}
