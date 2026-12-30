# Demo PlaySpot na VPS

Všechno patří do `/opt/playspot-demo`. Mimo tuto složku vznikne jen odkaz
`/usr/local/bin/playspot`, web v Apache a certifikát.

## 1. Kontrola serveru

Je potřeba Docker s pluginy Compose a Buildx a 550 MB dostupné paměti (sloupec available):

```bash
docker compose version; docker buildx version; free -m
```

## 2. Stažení souborů

```bash
git clone -q --depth 1 https://github.com/Unicorn-University-Projects/BDMI-2026-zima.git /tmp/playspot
sudo mkdir -p /opt/playspot-demo && sudo cp -r /tmp/playspot/deploy/demo/. /opt/playspot-demo/
sudo ln -sf /opt/playspot-demo/playspot /usr/local/bin/playspot; rm -rf /tmp/playspot
```

Stejnými příkazy se skripty později aktualizují, tajemství v `.env` zůstanou.

## 3. První nasazení

```bash
sudo playspot deploy
```

Skript vytvoří tajemství v `/opt/playspot-demo/.env`, stáhne repo, sestaví aplikaci,
nahraje demo data a ověří přihlášení. První běh trvá několik minut.

Kontrola, že se web nedostane na internet (má skončit chybou nebo vypršením):

```bash
sudo docker exec playspot-demo-web-1 wget -T 3 -qO- https://1.1.1.1
```

## 4. Apache a HTTPS

Nejdřív zjisti, jestli už pro subdoménu neexistuje web:

```bash
sudo apachectl -S 2>/dev/null | grep playspot
```

Pokud ano, vypni ho přes `sudo a2dissite NAZEV`. Potom:

```bash
sudo cp /opt/playspot-demo/apache/playspot.conf /etc/apache2/sites-available/
sudo a2ensite playspot && sudo apachectl configtest && sudo systemctl reload apache2
sudo certbot --apache -d playspot.huuhuu.hu
```

Na přesměrování HTTP na HTTPS odpověz ano. Certifikát se obnovuje sám.

## 5. Přihlášení přes Google (volitelné)

Klient u Googlu se zakládá podle `INSTALACE.md`, kapitola 4.6. Do jeho *Authorized redirect URIs*
patří i `https://playspot.huuhuu.hu/prihlaseni/google`.

Client ID a Client secret doplň ručně do `/opt/playspot-demo/.env` (skript ho při dalším
nasazení nepřepíše):

```env
GOOGLE_CLIENT_ID=…apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=…
```

Potom `sudo playspot deploy`. Client ID se zapéká do frontendu při sestavení, po jeho změně je
proto potřeba nasadit znovu. Bez těchto řádků tlačítko Google jen ohlásí, že přihlášení
není dostupné.

Auth sama na internet nevidí. Ke Googlu ji pustí kontejner `egress`, který předává spojení jen na
`accounts.google.com` a `oauth2.googleapis.com`. Kontrola (první příkaz má vypsat začátek JSON,
druhý skončit chybou):

```bash
sudo docker exec playspot-demo-auth-1 wget -T 5 -qO- https://accounts.google.com/.well-known/openid-configuration | head -c 80
sudo docker exec playspot-demo-auth-1 wget -T 3 -qO- https://1.1.1.1
```

Kontrola ze sekce 3, že web na internet nevidí, platí dál.

## Paměť

- Demo v klidu zabere asi 300 MB, pod zátěží kolem 550 MB. Každý kontejner má pevný strop,
  dohromady 768 MB.
- Sestavení běží odděleně se stropem 400 MB a jedním jádrem. Když nestačí, spadne jen ono.
- Při nedostatku paměti se demo na dobu sestavení zastaví. Když ani to nestačí, skript
  nasazení odmítne a běžící verzi nechá.
- Kdyby paměť došla celému serveru, systém ukončuje přednostně demo.

## Běžné ovládání

| Příkaz | Co udělá |
|---|---|
| `sudo playspot deploy` | nasadí aktuální `main`, data se obnoví |
| `sudo playspot deploy 820c19d` | nasadí zvolený commit, větev nebo tag |
| `sudo playspot reset-data` | obnoví demo data (spusť před prezentací) |
| `sudo playspot status` | běžící verze a stav služeb |
| `sudo playspot logs auth` | poslední řádky logu služby |

Běžící verze je vidět i na https://playspot.huuhuu.hu/version.txt.

## Odstranění

```bash
sudo playspot remove
```

Smaže kontejnery, databázi, image dema, mezipaměť sestavení i složku a vypíše příkazy
pro Apache a certifikát. Ručně zbude DNS záznam v Cloudflare a image `mysql:8.0`,
který může používat i něco jiného (`docker image rm mysql:8.0`).
