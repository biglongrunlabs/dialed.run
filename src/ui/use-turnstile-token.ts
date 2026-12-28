import { useRef, useState } from "react";

/**
 * A form's Turnstile answer, spent once. Cloudflare refuses a token it has
 * seen (`timeout-or-duplicate`), so a form refused for something else must not
 * resend it. `take` hands the answer to the one request that uses it, forgets
 * it, and remounts the widget (`widgetKey`) for a fresh one.
 *
 * `onToken` keeps its identity, so a re-render never tears the widget down.
 */
export function useTurnstileToken(): {
  onToken: (token: string | undefined) => void;
  widgetKey: number;
  take: () => string | undefined;
} {
  const token = useRef<string | undefined>(undefined);
  const [widgetKey, setWidgetKey] = useState(0);
  const [handlers] = useState(() => ({
    onToken: (next: string | undefined) => {
      token.current = next;
    },
    take: () => {
      const taken = token.current;
      token.current = undefined;
      setWidgetKey((key) => key + 1);
      return taken;
    },
  }));
  return { ...handlers, widgetKey };
}
