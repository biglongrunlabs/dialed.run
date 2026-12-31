/**
 * A belled page's loader: its own data and the bell, read side by side. The
 * route spreads `bell` into `BelledLayout`.
 *
 * It takes promises rather than calling `bellStateFn` itself: a file that
 * imports `./functions` drags TanStack Start's server entry in and cannot be
 * tested.
 */
export async function withBell<TData, TBell>(
  load: Promise<TData>,
  bell: Promise<TBell>,
): Promise<{ data: TData; bell: TBell }> {
  const [data, bellState] = await Promise.all([load, bell]);
  return { data, bell: bellState };
}
