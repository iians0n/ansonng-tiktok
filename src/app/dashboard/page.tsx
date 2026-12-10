import { BatonApp } from "@/components/BatonApp";
import { ErrorBoundary } from "@/components/ErrorBoundary";

export default function DashboardPage() {
  return (
    <ErrorBoundary>
      <BatonApp />
    </ErrorBoundary>
  );
}
