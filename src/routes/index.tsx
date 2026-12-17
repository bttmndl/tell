import { createFileRoute } from "@tanstack/react-router";
import { TellApp } from "@/components/tell-app";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  return <TellApp />;
}
