// Loader hook used by the smoke test: replaces @minecraft/* with a permissive mock
// that records event subscriptions, so the whole script graph can be imported.
export async function resolve(specifier, context, next) {
  if (specifier.startsWith("@minecraft/")) return { url: new URL("./stubs/mock-any.mjs", import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
}
