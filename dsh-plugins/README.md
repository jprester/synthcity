# SynthCity DSH bundles

Local DeepSeek Harness extension source for the SynthCity workflow:

- `synthcity-visual-shots` adds the right-sidebar **Visual shots** review page.
- `synthcity-browser-tools` mounts Chrome DevTools browser-use tools through the
  official browser-use service.

These are source bundles. Install one with DSH's `plugin_manager` using this
directory's absolute path; DSH links it into the desktop profile and stores the
link and other per-user state under `~/.dsh`. Do not edit the profile directly.

`node_modules` is generated and ignored by the repository. For the browser
tools bundle, run `npm ci --ignore-scripts` in its directory before
reloading it. Do not commit profile data, caches or logs; the bundle source,
manifest and patch are the shareable pieces.
