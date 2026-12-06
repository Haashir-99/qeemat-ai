// A tiny client-side router: seven fixed pages do not need a routing library.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type AnchorHTMLAttributes, type MouseEvent } from "react";

interface RouterState {
  path: string;
  search: string;
  hash: string;
  navigate: (to: string, opts?: { replace?: boolean; scroll?: boolean }) => void;
}

const Ctx = createContext<RouterState | null>(null);

function current() {
  const { pathname, search, hash } = window.location;
  return { path: pathname.replace(/\/+$/, "") || "/", search, hash };
}

export function RouterProvider({ children }: { children: React.ReactNode }) {
  const [loc, setLoc] = useState(current);

  useEffect(() => {
    const onPop = () => setLoc(current());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((to: string, opts: { replace?: boolean; scroll?: boolean } = {}) => {
    const url = new URL(to, window.location.href);
    const samePage = url.pathname === window.location.pathname;
    window.history[opts.replace ? "replaceState" : "pushState"](null, "", url.pathname + url.search + url.hash);
    setLoc(current());
    if (url.hash) {
      requestAnimationFrame(() => document.getElementById(url.hash.slice(1))?.scrollIntoView({ behavior: "smooth" }));
    } else if (opts.scroll !== false && !samePage) {
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    }
  }, []);

  const value = useMemo(() => ({ ...loc, navigate }), [loc, navigate]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRouter() {
  const r = useContext(Ctx);
  if (!r) throw new Error("useRouter outside RouterProvider");
  return r;
}

export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const { navigate } = useRouter();
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (rest.target && rest.target !== "_self") return;
    const url = new URL(href, window.location.href);
    if (url.origin !== window.location.origin) return;
    e.preventDefault();
    navigate(href);
  };
  return <a href={href} onClick={handle} {...rest} />;
}

/** Read query parameters as a plain object. */
export function useQuery(): Record<string, string> {
  const { search } = useRouter();
  return useMemo(() => Object.fromEntries(new URLSearchParams(search)), [search]);
}
