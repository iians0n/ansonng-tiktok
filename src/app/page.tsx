import { redirect } from "next/navigation";
import { LandingPage } from "@/components/LandingPage";

interface HomePageProps {
  searchParams: Promise<{ node?: string | string[] }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const nodeParam = Array.isArray(params?.node) ? params.node[0] : params?.node;
  if (nodeParam && nodeParam.trim()) {
    redirect(`/dashboard?node=${encodeURIComponent(nodeParam.trim())}`);
  }
  return <LandingPage />;
}
