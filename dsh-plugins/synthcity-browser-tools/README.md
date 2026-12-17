# SynthCity browser tools

Local DSH bundle that mounts the official browser-use service with the
Chrome DevTools MCP provider. It launches a headless Google Chrome with a
per-session profile, so a session can navigate local previews, inspect the
console, evaluate scripts, take screenshots and collect performance traces.
Chrome is discovered by the upstream provider; if Chrome is installed
elsewhere, add its path to the provider's `executablePath` config in
`cordis.patch.yml`.

The provider is initialized before a session is created or resumed. After
installing or reloading this bundle, start a new session to receive the
browser tools; the current session is not adopted retroactively.

The bundle is linked into the desktop profile from this directory. Its
provider dependencies are installed in this directory's `node_modules`; if
that folder is removed, run `npm ci --ignore-scripts` here before reloading
the bundle.
