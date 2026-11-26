// Node module hook: redirect @minecraft/* imports to local stubs for unit tests.
export async function resolve(specifier, context, next) {
  if (specifier === "@minecraft/server") return { url: new URL("./stubs/server.mjs", import.meta.url).href, shortCircuit: true };
  if (specifier === "@minecraft/server-ui") return { url: new URL("./stubs/server-ui.mjs", import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
}
