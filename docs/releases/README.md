# Preparing a Mnela release

1. Verify the clean install and an upgrade from the current public version. Run the workspace tests, production dependency audit, and the browser demo test.
2. Build unpublished Linux AMD64 and ARM64 OCI archives with `bash scripts/build-images.sh v2.0.0`. Artifacts go into `.artifacts/2.0.0/`. Inspect the OCI index and smoke-test the runtime on both architectures.
3. After maintainer approval, create and push the matching version tag. Run the **Prepare release** workflow with that tag. It publishes the versioned GHCR image set, checks each manifest and opens a draft GitHub release with release notes and GIFs. Publish the reviewed GitHub draft separately.
4. Serve the `site/` directory on the marketing host. The historical hostname in the repository is `get.mnela.io`. Confirm the actual hostname and DNS first. See `infra/caddy/Caddyfile.landing.example` for a static Caddy site block.

To use an offline artifact on a Docker host, load it with `docker load --input .artifacts/2.0.0/mnela-mcp.oci.tar`. The archived image names match the versioned Compose image references. Load the remaining service archives for a complete installation and set `MNELA_VERSION=v2.0.0` in your existing Compose environment.
