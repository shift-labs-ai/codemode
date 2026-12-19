# @shiftlabs/codemode-tailscale

A codemode [network](../../docs/sdk.md#send-traffic-through-a-network) that reaches a tailnet through a Tailscale node of its own: a userspace `tailscaled`, with no root, no TUN device and no listening port.

```typescript
import { Codemode } from "@shiftlabs/codemode";
import { installTailscale, tailscale } from "@shiftlabs/codemode-tailscale";

const ops = tailscale({
  dir: "/var/lib/agent/tailnet",
  authKey: tailnetKey,
  tags: ["tag:agent-ops"],
  programs: () => installTailscale(binaries),
});

const codemode = Codemode.create({ plugins, connections, networks: { ops } });
// A connection with `network: "ops"` now reaches the tailnet's devices.
```

It needs a codemode newer than 0.48.0.

## The node

The node starts the first time a call needs it and stops after `idleMs` (5 minutes) without a call or an open connection. It keeps its state in memory and joins as an ephemeral device, so every start is a fresh device with the same tags, which is what the tailnet's access rules are written against. `close()` stops it now and removes the device; a start in progress ends there, refusing the calls that waited on it.

`describe()` says what device the node joined as: its MagicDNS name, its Tailscale addresses, the tags the tailnet gave it, and, with an exit node, whether that exit node can carry a call now and why not (`unready`). It starts the node to look, so a login that cannot sign in is refused with Tailscale's reason, as a call would be. A host uses it to check a login before an agent relies on it.

Its control socket is a file in `dir`, which must be a folder only this process's user may enter (mode 0700, owned by it). A folder others can enter refuses to start a node. The secret is written to a file there for the sign-in, read once and removed: it is never on a command line. The node signs in with `--shields-up`, so it accepts no connection from the tailnet.

| Option | Purpose |
|---|---|
| `dir` | The node's private folder |
| `authKey` | A Tailscale OAuth client secret (`tskey-client-…`) allowed to create keys for `tags`, or an auth key that carries its own tags |
| `tags` | The tags the device joins with |
| `hostname` | The device's name on the tailnet |
| `controlUrl` | A control server other than Tailscale's, such as a self-hosted Headscale |
| `exitNode` | A device to send every non-tailnet host through |
| `programs` | Where `tailscaled` and `tailscale` are, or what installs them. `TAILSCALE_BINARIES` pins Tailscale's Linux builds by size and SHA-256 for a host's `BinaryManager` |
| `idleMs`, `startTimeoutMs` | When an idle node stops (5 minutes), and how long a start may take once its programs are in place (60 seconds): a start still going then is stopped and the call refused |

## What it reaches

Without an exit node, only tailnet devices: a host is dialed once it is found among the tailnet's devices, by its MagicDNS name, its short name or a Tailscale address. Anything else is refused before any dial. Tailscale encrypts what it carries end to end, so plain `http` to a device is allowed.

With `exitNode`, every other host goes through that device, so the internet sees its address. A call is refused, never sent from this machine, unless the exit node is set, online and offering itself. Past the exit node the traffic is ordinary internet, so plain `http` to such a host stays refused.

A refusal is a `NetworkRefused` that says why: the host is not a device, the access rules give the tags no way to it, the sign-in failed, the node could not start (a folder others may enter, programs that will not install) or did not start within `startTimeoutMs`.

## The login as a connection

The package also ships a `tailnet` plugin with no actions, whose connection holds the login (`authKey`, `tags`, `hostname`, `exitNode`, `controlUrl`), so a host stores it as it stores any other login.
