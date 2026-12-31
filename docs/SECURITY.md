# Security

Kandinsky runs a local server for its window, can serve a vault to the network (`kandinsky serve --listen`), runs plugins with their own permissions, and keeps secrets outside the vault. A weakness in any of these matters.

## Reporting a vulnerability
**Keep vulnerability details private.** On the repository, check **Security → Advisories** for **Report a vulnerability**.
If that button is unavailable, you can use the [feedback form](https://github.com/antimajorana/Kandinsky/issues/new?template=feedback.yml)
to ask the maintainer to enable private reporting. That request is public. Include only the request for a private channel.
Keep all details, files and contact information out of public issues.

Once you have a private channel, include
- what an attacker can do, and from where (the same machine, the network, a plugin, a vault file);
- the steps or a proof of concept;
- the version (`kandinsky --version`) or the commit.

You will get an answer within a week. A fix is released before the details are made public, and the report is credited unless you ask otherwise.

## What is in scope
- The core's HTTP API and its guards: the local lock, the sign-in, served mode, trusted-proxy headers (`docs/guides/SERVER.md`).
- Plugin isolation: the `net` host list, secrets that never reach a plugin, helpers' access to the API (`docs/guides/PLUGIN-API.md`), and the service sign-ins kept for plugins.
- Path handling: no file outside the vault reached through the API.
- The Android app's sign-in and its token.

## Supported versions
Only the latest release and `main`.
