// npm child processes do not understand configuration injected for the pnpm parent.
const pnpmKeys = new Set([
  'npm_config_npm_globalconfig',
  'npm_config_strict_peer_dependencies',
  'npm_config_verify_deps_before_run',
  'npm_config__jsr_registry',
])
export const npmEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !pnpmKeys.has(key.toLowerCase())),
)
