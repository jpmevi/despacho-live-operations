import type { Metadata } from "next";
import { dict } from "@/i18n.ts";
import { Track } from "@/ui/Track.tsx";

export const metadata: Metadata = { title: `${dict.en.track.title}, Despacho`, robots: { index: false, follow: false }, alternates: { canonical: null } };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <Track token={(await params).token} lang="en" />;
}
