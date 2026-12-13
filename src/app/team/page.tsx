import { redirect } from "next/navigation";

// Preserve old bookmarks without maintaining a second chat interface.
export default async function LegacyTeamPage({
  searchParams,
}: {
  searchParams: Promise<{ connect?: string | string[] }>;
}) {
  const { connect } = await searchParams;
  redirect(connect === "1" ? "/dashboard?connect=1" : "/dashboard?space=space-brain");
}
