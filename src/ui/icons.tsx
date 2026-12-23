/** One hand, one weight: 2 px strokes on a 20 px grid, like pictograms on a road sign. */
const Icon = ({ children, size = 20 }: { children: React.ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true">{children}</svg>
);
export const Barrier = () => <Icon><path d="M2 6h16v5H2zM5 11v6M15 11v6M6 6 3.5 11M11 6l-2.5 5M16 6l-2.5 5" /></Icon>;
export const Rain = () => <Icon><path d="M5 11a3.5 3.5 0 0 1 .6-7A4.5 4.5 0 0 1 14 5a3 3 0 0 1 .8 6M6 14l-1 3M10.5 14l-1 3M15 14l-1 3" /></Icon>;
export const Rush = () => <Icon><circle cx="10" cy="10" r="7.5" /><path d="M10 5.500V10l3 2" /></Icon>;
export const Signal = () => <Icon><path d="M10 11v6M6 7a5.5 5.5 0 0 1 8 0M3 4a10 10 0 0 1 14 0M3 17 17 3" /></Icon>;
export const Back = () => <Icon><path d="M12 4 6 10l6 6" /></Icon>;
export const Grip = () => <Icon><path d="M7 5h.01M13 5h.01M7 10h.01M13 10h.01M7 15h.01M13 15h.01" strokeWidth="2.5" /></Icon>;
export const Plus = () => <Icon><path d="M10 4v12M4 10h12" /></Icon>;
export const Minus = () => <Icon><path d="M4 10h12" /></Icon>;
export const Frame = () => <Icon><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" /></Icon>;
export const Cross = () => <Icon><path d="m5 5 10 10M15 5 5 15" /></Icon>;

export type Mark = "full" | "empty" | "stop" | "off" | "done" | "none";
/** The same shapes the map uses, for the lists. */
export function Shape({ mark, late = false }: { mark: Mark; late?: boolean }) {
  return (
    <svg className="mark" data-late={late || undefined} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      {mark === "full" && <path d="M14.5 8 2 14l3-6-3-6z" fill="currentColor" />}
      {mark === "empty" && <path d="M13 8 3.5 12.5 5.8 8 3.5 3.500z" fill="none" stroke="currentColor" strokeWidth="1.8" />}
      {mark === "stop" && <path d="M3 3h10v10H3z" fill="currentColor" />}
      {mark === "off" && <path d="m3 3 10 10M13 3 3 13" stroke="currentColor" strokeWidth="2.6" />}
      {mark === "done" && <path d="m2.5 8.5 3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2.2" />}
      {mark === "none" && <circle cx="8" cy="8" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="2.5 2.5" />}
    </svg>
  );
}
