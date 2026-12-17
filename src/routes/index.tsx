import { createFileRoute } from "@tanstack/react-router";
import { PhoneDrive } from "@/components/phone-drive";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  return <PhoneDrive />;
}
