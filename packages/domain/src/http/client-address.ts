const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function ipv4Octets(text: string): number[] | null {
  const match = IPV4.exec(text);
  if (!match) return null;
  const octets = match.slice(1).map(Number);
  return octets.every((octet) => octet <= 255) ? octets : null;
}

/** Eight 16-bit groups of an IPv6 text, or null when it is not IPv6 (port of upstream `ipv6Groups`). */
function ipv6Groups(text: string): number[] | null {
  if (!text.includes(":")) return null;
  let value = text;
  const tail = value.slice(value.lastIndexOf(":") + 1);
  if (tail.includes(".")) {
    const octets = ipv4Octets(tail);
    if (!octets) return null;
    const hex = (hi: number, lo: number) => ((hi << 8) | lo).toString(16);
    value = `${value.slice(0, value.lastIndexOf(":") + 1)}${hex(octets[0]!, octets[1]!)}:${hex(octets[2]!, octets[3]!)}`;
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string): number[] | null => {
    if (part === "") return [];
    const groups = part.split(":");
    if (!groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) return null;
    return groups.map((group) => parseInt(group, 16));
  };
  const head = parse(halves[0]!);
  const rest = halves.length === 2 ? parse(halves[1]!) : [];
  if (!head || !rest) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - rest.length;
  if (missing < 1) return null;
  return [...head, ...Array<number>(missing).fill(0), ...rest];
}

/**
 * The bucket an address counts in for the per-address throttle (port of upstream `limitAddress`,
 * api/server.js:1236-1251): an IPv4-mapped IPv6 counts as its IPv4, any other IPv6 by its /64 (one household or VPS
 * must not own 2^64 buckets), and anything malformed as `unknown`. Never throws.
 */
export function normalizeClientAddress(raw: string | null | undefined): string {
  const text = String(raw ?? "")
    .trim()
    .replace(/^\[|\]$/g, "")
    .toLowerCase();
  const groups = ipv6Groups(text);
  if (groups) {
    if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
      const [g6, g7] = [groups[6]!, groups[7]!];
      return `${g6 >> 8}.${g6 & 255}.${g7 >> 8}.${g7 & 255}`;
    }
    return `${groups
      .slice(0, 4)
      .map((group) => group.toString(16))
      .join(":")}::/64`;
  }
  return ipv4Octets(text) ? text : "unknown";
}
