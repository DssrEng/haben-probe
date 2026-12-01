#!/usr/bin/env bash
# Vorübergehend (#2329): Warum hängt gesetze-im-internet.de vom Runner aus? Nur Ausgabe, keine Issues.
# Kommt vor dem Merge wieder heraus.
set -u
HOST=www.gesetze-im-internet.de
NORM=https://$HOST/ustg_1980/__13b.html
ZIP=https://$HOST/ustg_1980/xml.zip
UA="Haben-Jahreswerte/1.0 (+https://github.com/Speicherstadt/haben)"

echo "== Runner"
echo "Zeit: $(date -u +%FT%TZ)"
echo "Öffentliche IP: $(curl -sS -m 10 https://api.ipify.org || echo unbekannt)"
echo "== DNS"
getent ahosts $HOST | head -5
dig +short $HOST A 2>/dev/null
dig +short $HOST AAAA 2>/dev/null

probe() {
  local name=$1; shift
  echo "-- $name"
  curl -sS -o /dev/null --connect-timeout 15 -m 30 \
    -w 'http=%{http_code} ip=%{remote_ip} dns=%{time_namelookup}s tcp=%{time_connect}s tls=%{time_appconnect}s erstes_byte=%{time_starttransfer}s gesamt=%{time_total}s bytes=%{size_download}\n' \
    "$@" 2>&1
}

echo "== TCP 443 direkt"
for ip in $(getent ahostsv4 $HOST | awk '{print $1}' | sort -u); do
  start=$(date +%s.%N)
  if timeout 15 bash -c "</dev/tcp/$ip/443" 2>/dev/null; then r=offen; else r=zu/zeitüberschreitung; fi
  echo "$ip: $r nach $(echo "$(date +%s.%N) - $start" | bc)s"
done
echo "== TCP 80 direkt"
for ip in $(getent ahostsv4 $HOST | awk '{print $1}' | sort -u); do
  if timeout 15 bash -c "</dev/tcp/$ip/80" 2>/dev/null; then echo "$ip: offen"; else echo "$ip: zu/zeitüberschreitung"; fi
done

echo "== curl"
probe "Norm, curl-Standard" "$NORM"
probe "Norm, IPv4" -4 "$NORM"
probe "Norm, eigener User-Agent" -A "$UA" "$NORM"
probe "Norm, User-Agent von Bun" -A "Bun/1.3" "$NORM"
probe "Norm, http://" "http://$HOST/ustg_1980/__13b.html"
probe "XML-Paket UStG" "$ZIP"
probe "Startseite" "https://$HOST/"
probe "Rechtsinformationsportal (API)" "https://testphase.rechtsinformationen.bund.de/v1/legislation?searchTerm=Umsatzsteuergesetz&size=1"
probe "Vergleich: bundesfinanzministerium.de" "https://www.bundesfinanzministerium.de/"

echo "== curl -v (nur Verbindungsaufbau)"
curl -v -o /dev/null --connect-timeout 15 -m 30 "$NORM" 2>&1 | grep -E '^\*' | head -20

echo "== Bun fetch, einzeln"
bun -e '
const url = process.argv[1];
for (const ua of [undefined, process.argv[2]]) {
  const t = performance.now();
  try {
    const r = await fetch(url, { headers: ua ? { "User-Agent": ua } : {}, signal: AbortSignal.timeout(30000) });
    await r.arrayBuffer();
    console.log(`UA ${ua ?? "Bun-Standard"}: HTTP ${r.status} nach ${Math.round(performance.now() - t)} ms`);
  } catch (e) {
    console.log(`UA ${ua ?? "Bun-Standard"}: ${e.message} nach ${Math.round(performance.now() - t)} ms`);
  }
}' "$NORM" "$UA"

echo "== Nach 60 s Pause noch einmal"
sleep 60
probe "Norm, curl-Standard" "$NORM"
probe "Rechtsinformationsportal (API)" "https://testphase.rechtsinformationen.bund.de/v1/legislation?searchTerm=Umsatzsteuergesetz&size=1"
