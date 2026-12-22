import { lookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";

/** Everything on IPv4 that is not the public internet. */
const internal = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8], // this machine
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // shared by providers
  ["127.0.0.0", 8], // this machine
  ["169.254.0.0", 16], // one network link, which holds the AWS metadata address
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24], // examples
  ["192.88.99.0", 24], // old IPv6 relays
  ["192.168.0.0", 16],
  ["198.18.0.0", 15], // speed tests
  ["198.51.100.0", 24], // examples
  ["203.0.113.0", 24], // examples
  ["224.0.0.0", 4], // groups of machines
  ["240.0.0.0", 4], // reserved
] as const) {
  internal.addSubnet(network, bits, "ipv4");
}

/** On IPv6 the public internet is one range, less a few parts of it. */
const publicIpv6 = new BlockList();
publicIpv6.addSubnet("2000::", 3, "ipv6");
const internalIpv6 = new BlockList();
internalIpv6.addSubnet("2001::", 23, "ipv6"); // tunnels, which can hide an IPv4 address
internalIpv6.addSubnet("2001:db8::", 32, "ipv6"); // examples
internalIpv6.addSubnet("2002::", 16, "ipv6"); // hides an IPv4 address
internalIpv6.addSubnet("3fff::", 20, "ipv6"); // examples

export function isPublicAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !internal.check(address, "ipv4");
    case 6:
      return (
        publicIpv6.check(address, "ipv6") &&
        !internalIpv6.check(address, "ipv6")
      );
    default:
      return false;
  }
}

export class InternalAddressError extends Error {
  readonly code = "INTERNAL_ADDRESS";
}

/**
 * Finds the addresses of a name, and refuses it if any of them is internal. The
 * connection is then made to the address that was checked, so a name cannot
 * change its address in between.
 */
export function guardedLookup(
  isAllowed: (address: string) => boolean,
): LookupFunction {
  return (hostname, options, callback) => {
    lookup(hostname, { ...options, all: true }, (error, addresses) => {
      const [first] = addresses ?? [];
      if (error || !first) {
        callback(error ?? new Error(`${hostname} has no address`), "");
      } else if (!addresses.every(({ address }) => isAllowed(address))) {
        callback(new InternalAddressError(hostname), "");
      } else if (options.all) {
        callback(null, addresses);
      } else {
        callback(null, first.address, first.family);
      }
    });
  };
}
