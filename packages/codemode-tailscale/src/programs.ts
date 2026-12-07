/**
 * The Tailscale programs a node runs, `tailscaled` and `tailscale`: the
 * release they are pinned to, and how a host's `BinaryManager` installs
 * them.
 */

import type { BinaryDeclarations, BinaryManager } from "@shiftlabs/codemode";

const VERSION = "1.104.7";
const ARTIFACTS = {
  "linux-x86_64": {
    size: 41386551,
    digest: "e56693ff74a64f2591b7e819c280635a100aae1ddfb0ef058fcd052b7cd8d16c",
    arch: "amd64",
  },
  "linux-aarch64": {
    size: 38069792,
    digest: "d6bed2720310b328b861f943d7b4016c5358a9bad60575eb51e8143b79068484",
    arch: "arm64",
  },
} as const;

function declaration(program: "tailscaled" | "tailscale") {
  return {
    check: ["--version"],
    platforms: Object.fromEntries(
      Object.entries(ARTIFACTS).map(([platform, a]) => [
        platform,
        {
          size: a.size,
          hash: "sha256" as const,
          digest: a.digest,
          format: "tar.gz" as const,
          path: `tailscale_${VERSION}_${a.arch}/${program}`,
          providers: [
            {
              url: `https://pkgs.tailscale.com/stable/tailscale_${VERSION}_${a.arch}.tgz`,
            },
          ],
        },
      ]),
    ),
  };
}

/**
 * The Tailscale programs, pinned by size and SHA-256 (as Tailscale
 * publishes them), for a host's `BinaryManager` to install. Linux only:
 * the node is a Linux userspace daemon.
 */
export const TAILSCALE_BINARIES: BinaryDeclarations = {
  tailscaled: declaration("tailscaled"),
  tailscale: declaration("tailscale"),
};

/** Install both programs with the host's manager; answers their paths. */
export async function installTailscale(
  manager: BinaryManager,
): Promise<TailscalePrograms> {
  return {
    tailscaled: await manager.install(
      "tailscaled",
      TAILSCALE_BINARIES.tailscaled,
    ),
    tailscale: await manager.install("tailscale", TAILSCALE_BINARIES.tailscale),
  };
}

export interface TailscalePrograms {
  tailscaled: string;
  tailscale: string;
}
