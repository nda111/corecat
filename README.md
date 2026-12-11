# corecat

The shared core of the [CSW Studio](https://hubcat.ghyeok.com) apps (tabcat, pdfcat, bibcat): a framework, so nothing in it runs on its own. [hubcat](https://github.com/nda111/hubcat) puts it together with the apps.

| Folder | What | State |
|---|---|---|
| `server/` | `corecat-server` (Python, FastAPI): accounts, sign-in and two-step sign-in, sync, shared workspaces, mail, the admin page, backups, Tailscale; each app as a plugin (`/api/<app>/...`); connecting a hub (PKCE, tokens), CORS, and the bus between apps (WebSocket) | in progress |
| `ui/` | `@corecat/ui`: shared components and styles | planned |
| `client/` | `@corecat/client`: the hub iframe, `family.find` / `ask` | planned |
| `extension/` | `@corecat/extension`: an extension's link to the server | planned |

## The server, while working on it

Python is managed with [uv](https://docs.astral.sh/uv/).

```sh
cd server
uv sync
uv run python tests/test_api.py       # the accounts, admin, sync, shares and backups API
uv run python tests/test_plugins.py   # apps as plugins
uv run python tests/test_connect.py   # connecting a hub: PKCE, tokens, CORS
uv run python tests/test_bus.py       # the bus
```

An app's server part is a plugin: see the docstring of `server/corecat/plugin.py`.

English and Korean only.

## License

MIT
