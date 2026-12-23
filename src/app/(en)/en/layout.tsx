import { meta, Shell } from "@/app/shell.tsx";

export { viewport } from "@/app/shell.tsx";
export const metadata = meta("en");

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Shell lang="en">{children}</Shell>;
}
