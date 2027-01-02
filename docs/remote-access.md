# Remote access

termdeck spawns real shells, so it binds loopback (`127.0.0.1`) by default and never
exposes a shell without a credential. Three ways to reach it from another device, safest first.

## 1. Tailscale Serve (recommended)

The server stays on loopback; Tailscale terminates TLS and only devices on your tailnet can reach it.

```bash
TD_ALLOWED_HOSTS=mybox.tail1234.ts.net npm start     # your machine's MagicDNS name
tailscale serve --bg 3000                            # https://mybox.tail1234.ts.net → 127.0.0.1:3000
```

- `TD_ALLOWED_HOSTS` is a comma-separated list of **exact** hostnames added to the Origin + Host
  check (DNS-rebind / cross-site protection). No wildcards (they're ignored with a warning);
  unset = localhost only.
- Setting it switches to a per-start access token (same as a non-loopback `HOST`): open the
  `/?t=<token>` URL printed at startup once per device; a cookie authorizes that browser.
  (Local-only mode also needs a sign-in, but with a persistent secret — see `termdeck open`.)
  Anyone else on the tailnet gets 401 without it.
- Use `tailscale serve`, **never** `tailscale funnel` — funnel publishes it to the public internet.

## 2. SSH tunnel

```bash
ssh -L 3000:127.0.0.1:3000 you@host     # then open http://127.0.0.1:3000
```

Nothing to configure: from the server's point of view it's a local connection.

## 3. Bind to the network (trusted LAN only)

`HOST=0.0.0.0 npm start` — shells are reachable by anyone who can reach the port. termdeck
generates a random per-start token and prints a `/?t=<token>` URL; requests and WebSocket
upgrades without the resulting cookie get 401. There is no TLS, so prefer options 1–2.

## Phone notifications

Reaching termdeck from a phone doesn't tell you *when* to. Set a webhook and the server pings you when an agent
hits a permission prompt (needs the [agent hooks](agent-hooks.md)):

```bash
TD_NOTIFY_URL=https://ntfy.sh/my-secret-topic npm start     # subscribe to the topic in the ntfy phone app
```

- `TD_NOTIFY_EVENTS=permission_request,stop` — which events fire (default `permission_request`, which also covers a script's
  `termdeck ask`). A `stop` is sent once no Claude Code sub-agent is left running, and after every run of a [loop](agent-hooks.md#loops). Add `notify` to forward [`termdeck notify`](agent-hooks.md#events-from-your-own-scripts) as well.
- `TD_NOTIFY_DETAIL=1` — include the command/detail in the message. Off by default: commands can contain secrets,
  and the message goes to a third party. Known secret shapes are redacted even then (`TD_REDACT=0` turns that off), but that is pattern based, not a guarantee.
- Max one message per terminal per event type per minute; a dead webhook is ignored (one warning).
- The body carries a `url` (`/#t=<id>`); tapping the ntfy notification opens termdeck on that terminal.
  The link uses the `TD_ALLOWED_HOSTS` address you last opened termdeck on since it started, so use it via Tailscale
  Serve (option 1) and sign in on the phone once after each start. Before that it is the computer's own address.
- ntfy topics are public-by-name: pick an unguessable one or self-host.
