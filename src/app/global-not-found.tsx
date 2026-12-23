import { Shell } from "./shell.tsx";

export const metadata = { title: "404, Despacho" };

export default function NotFound() {
  return (
    <Shell lang="es">
      <main className="plain">
        <h1>Esta página no existe</h1>
        <p lang="en">This page does not exist</p>
        <a className="tool" href="/">Despacho</a>
      </main>
    </Shell>
  );
}
