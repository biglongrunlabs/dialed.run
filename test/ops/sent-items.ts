/**
 * Every JSON line of every envelope the fetch spy was handed.
 */
export function sentItems(fetchSpy: {
  mock: { calls: unknown[][] };
}): unknown[] {
  return fetchSpy.mock.calls.flatMap((call) => {
    const init = call[1];
    const body =
      typeof init === "object" && init !== null && "body" in init
        ? init.body
        : undefined;
    const text = typeof body === "string" ? body : "";
    return text
      .split("\n")
      .filter((line) => line.length > 0)
      .map((line): unknown => JSON.parse(line));
  });
}
