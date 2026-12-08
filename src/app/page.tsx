import { BatonApp } from "@/components/BatonApp";
import { ErrorBoundary } from "@/components/ErrorBoundary";

export default function HomePage() {
  return (
    <ErrorBoundary>
      <BatonApp />
    </ErrorBoundary>
  );
}
