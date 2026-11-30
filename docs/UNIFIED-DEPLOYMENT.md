# Unified deployment

Default build commands remain unchanged. The optional command node Office/build.mjs --configured config.json emits the same application shell with activation modules and a pinned public key to dist/configured. The legacy --enterprise command remains an alias with its original output directory. Both configured outputs are staging only: the document workspace is inert and PWA assets are not yet emitted. Do not publish as a production app.

Next gates:
1. Reuse buildPwa and ensure configuration changes invalidate the shell cache without changing the displayed application version. Exclude autorizzazioni.json from all cache paths. Test subpath hosting and offline denial.
2. Integrate explicit per-operation gates, including mixed operations, downloads and keyboard/drop paths; refresh before reserved actions and periodically. Keep default mode storage-free and network-free.
3. Extend Pages workflow with explicit opt-in configuration; never publish private keys or employee registries by default. Apache remains an optional static host. Test both deployment layouts with browser automation.
4. Verify real Office files, accessibility, revocation and host propagation before release.

No client-side flag provides real authentication. The public source can be modified. GitHub Pages does not offer custom Apache headers and registry changes may be delayed by CDN caching or deployment. Use organisational server authentication for confidential resources.
