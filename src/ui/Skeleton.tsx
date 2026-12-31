/**
 * Loading block at the real content's dimensions, which the caller gives in
 * className. No spinners (docs/product.md §System states).
 *
 * `breathe`, not Tailwind's `animate-pulse`: it is the product's one waiting
 * device, and it stops under `prefers-reduced-motion`, which `animate-pulse`
 * does not.
 */
export function Skeleton({ className }: Readonly<{ className: string }>) {
  return (
    <div
      aria-hidden="true"
      className={`breathe rounded-tight bg-hairline ${className}`}
    />
  );
}
