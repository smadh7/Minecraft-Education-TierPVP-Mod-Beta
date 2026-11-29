// Loader hook for the persistence harness: every @minecraft/* import gets
// tests/harness/engine.mjs (one shared instance per process).
export async function resolve(specifier, context, next) {
  if (specifier.startsWith("@minecraft/")) return { url: new URL("./engine.mjs", import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
}
