import dns from "dns";
import net from "net";

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, "").split("%")[0].trim().toLowerCase();
  if (!clean) return true;

  if (clean.startsWith("::ffff:")) {
    const mappedV4 = clean.slice(7);
    if (net.isIPv4(mappedV4)) {
      return isPrivateOrReservedIp(mappedV4);
    }
  }

  if (net.isIPv4(clean)) {
    const parts = clean.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }

  if (net.isIPv6(clean)) {
    if (clean === "::" || clean === "::1") return true;
    if (clean.startsWith("fe8") || clean.startsWith("fe9") || clean.startsWith("fea") || clean.startsWith("feb")) {
      return true; // fe80::/10 link-local
    }
    if (clean.startsWith("fc") || clean.startsWith("fd")) {
      return true; // fc00::/7 unique local
    }
    if (clean.startsWith("ff")) return true; // multicast
    return false;
  }

  return true;
}

export async function validateSafeOutboundWebhookUrl(
  rawUrl: string,
  options: { resolveDns?: boolean } = {}
): Promise<{ valid: boolean; normalizedUrl?: string; error?: string }> {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    return { valid: true, normalizedUrl: "" };
  }
  if (trimmed.length > 500) {
    return { valid: false, error: "Webhook URL exceeds maximum length (500 characters)." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "CRM webhook URL must be a valid HTTPS URL." };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, error: "CRM webhook URL must use HTTPS." };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: "CRM webhook URL must not contain embedded credentials." };
  }

  const host = parsed.hostname.trim().toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return { valid: false, error: "Private, loopback, or internal webhook hostnames are blocked." };
  }

  if (net.isIP(host) && isPrivateOrReservedIp(host)) {
    return { valid: false, error: "Private or reserved IP webhook destinations are blocked." };
  }

  if (options.resolveDns !== false && !net.isIP(host)) {
    try {
      const addresses = await dns.promises.lookup(host, { all: true, verbatim: true });
      if (!addresses || addresses.length === 0) {
        return { valid: false, error: "CRM webhook hostname could not be resolved via DNS." };
      }
      if (addresses.some((addr) => isPrivateOrReservedIp(addr.address))) {
        return {
          valid: false,
          error: "CRM webhook hostname resolves to a private or reserved network address.",
        };
      }
    } catch {
      return { valid: false, error: "CRM webhook hostname DNS lookup failed." };
    }
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}
