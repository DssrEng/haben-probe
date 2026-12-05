import { erzeugeClientIp } from "@speicherstadt/auth-sicherheit/client-ip";
import { env } from "./env.ts";

/**
 * Loopback und private Netze: Caddy aus compose.yml und den Quadlets erreicht die App über ein Container-Netz, ein Ingress in
 * Kubernetes über das Pod-Netz. Wer die App selbst so ins Netz stellt, dass Clients sie aus diesen Netzen direkt erreichen,
 * setzt HABEN_TRUSTED_PROXIES auf die Adresse seines Proxys.
 */
const STANDARD_PROXYS = ["127.0.0.0/8", "::1", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"];

/** Header, in dem handleAuth Better Auth die ermittelte Adresse übergibt; ein mitgeschickter Wert wird immer ersetzt */
export const CLIENT_IP_HEADER = "x-haben-client-ip";

let ermitteln: ReturnType<typeof erzeugeClientIp> | undefined;

/**
 * Adresse der direkten Gegenstelle. Nitro (srvx) hängt die Anfrage von node:http an runtime.node.req. Eine Request ohne sie
 * kam nicht über das Netz, sondern aus dem Prozess selbst (Tests, Aufrufe im Server): Sie zählt wie ein Proxy auf Loopback.
 */
export function gegenstelle(request: Request): string {
  const node = (request as { runtime?: { node?: { req?: { socket?: { remoteAddress?: string } } } } }).runtime?.node;
  return node ? (node.req?.socket?.remoteAddress ?? "") : "127.0.0.1";
}

/**
 * Client-Adresse für Rate-Limits: X-Forwarded-For zählt nur, soweit vertraute Proxys es geschrieben haben. Wer die App am
 * Proxy vorbei erreicht, kann so keine Adresse vorgeben und das Rate-Limit nicht mit jeder Anfrage neu beginnen.
 */
export function clientIp(request: Request): string | null {
  ermitteln ??= erzeugeClientIp({ vertrauteProxys: env().HABEN_TRUSTED_PROXIES ?? STANDARD_PROXYS });
  return ermitteln(request.headers, gegenstelle(request));
}

/** Kopie der Anfrage mit der ermittelten Adresse in CLIENT_IP_HEADER, ohne einen mitgeschickten Wert */
export function mitClientIp(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.delete(CLIENT_IP_HEADER);
  const ip = clientIp(request);
  if (ip) headers.set(CLIENT_IP_HEADER, ip);
  // Nicht new Request(request, { headers }): Bun übernimmt bei leeren Headers wieder die der alten Anfrage, samt mitgeschicktem Wert
  return new Request(request.url, { method: request.method, headers, body: request.body, signal: request.signal, duplex: "half" } as RequestInit);
}
