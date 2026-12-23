import { meta, Shell } from "@/app/shell.tsx";

export { viewport } from "@/app/shell.tsx";
export const metadata = meta("es");

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Shell lang="es">{children}</Shell>;
}
