# Scénář demonstrace PlaySpot

Délka: cca 8–10 minut. Podklady: `db/seed_demo.sql`, `db/README_DEMO.md`.

## Demo účty

Heslo u všech: `Demo1234`

| Role | Jméno | E-mail | Co s účtem během dema | Heslo |
|---|---|---|---|---|
| Sportovec | Jana Nováková | `jana.novakova@demo.cz` | Přihlášení, hledání, nová víceslotová rezervace, Moje rezervace, storno, hodnocení | `Demo1234` |     
| Sportovec | Petr Svoboda | `petr.svoboda@demo.cz` | Jen záloha / ukázka, že v přehledu provozovatele je i jiný sportovec | `Demo1234` |
| Provozovatel | Martin Dvořák | `martin.dvorak@demo.cz` | Areály Stromovka a Holešovice, otevírací doba, schválení / zamítnutí, kontrola `cancelledBy` | `Demo1234` |
| Provozovatel | Eva Černá | `eva.cerna@demo.cz` | Druhý provozovatel (Vinohrady); během krátkého dema není nutný | `Demo1234` |

## Pre-demo checklist

- [ ] Běží MySQL, gateway (`:4000`), auth, venue, booking, review a frontend (`:5173`).
- [ ] Na starší DB jsou migrace `003` (`cancelledBy`) a `004` (`reservation_slots`).
- [ ] Demo data jsou nahraná: `node db/seed_demo.mjs` (nebo SQL postup v `db/README_DEMO.md`).
- [ ] Kontrola seedu: 4 účty `@demo.cz`, ve Stromovce je neaktivní Kurt 3.
- [ ] Ověření přihlášení Jany i Martina ještě před publikem.
- [ ] Prohlížeč: odhlásit předchozí účet, ideálně anonymní okno.
- [ ] URL: frontend [http://localhost:5173](http://localhost:5173), přihlášení [http://localhost:5173/prihlaseni](http://localhost:5173/prihlaseni), gateway [http://localhost:4000/health](http://localhost:4000/health).

Živou rezervaci zakládejte na **Kurt 2 – umělá tráva**, datum **zítra nebo pozítří**, sloty **17:00 a 18:00**. Seed tyto sloty nechává volné.

---

## 1. Úvod a přihlášení sportovce (~1 min)

**Co naklikat:** Otevřít `/prihlaseni`, zadat `jana.novakova@demo.cz` / `Demo1234`, Přihlásit se. Po toastu zůstat na `/hledat`.

**Co říct:** PlaySpot spojuje sportovce a provozovatele — tady se Jana přihlásí jako sportovkyně a jde hledat volný termín.

## 2. Vyhledávání sportovišť (~2 min)

**Co naklikat:**

1. Sport **Tenis**, lokalita **Praha**, datum **zítřek**, Hledat.
2. Na výsledcích přepnout řazení (cena / název) a otevřít **Kurt 1 – antuka**.
3. Ukázat štítek s průměrem a recenzi, v kalendáři sloty: dopoledne běžná cena, od 17:00 špička.
4. Zpět na výsledky — **Kurt 3 – rekonstrukce** ve výpisu není.
5. Volitelně změnit sport na Badminton a ukázat druhý areál v Praze.

**Co říct:** Vyhledávání bere jen aktivní sportoviště s volným slotem; na detailu je vidět ceník, špička i hodnocení od sportovců.

## 3. Vytvoření víceslotové rezervace (~1,5 min)

**Co naklikat:** Otevřít **Kurt 2 – umělá tráva**, zvolit datum zítřka (nebo pozítří), označit **17:00** a **18:00**, Pokračovat k rezervaci, doplnit krátkou poznámku, Potvrdit rezervaci. Pak **Moje rezervace** — nová položka čeká na potvrzení a ukazuje dvě hodiny.

**Co říct:** Jedna rezervace může pokrýt víc hodin najednou a cena se sečte včetně špičky; provozovatel ji ještě musí potvrdit.

## 4. Přepnutí na provozovatele (~3 min)

**Co naklikat:**

1. Odhlásit se, přihlásit `martin.dvorak@demo.cz`.
2. **Areály** → **TK Demo Stromovka**: aktivní kurty a Kurt 3 se stavem čeká na nastavení / neaktivní.
3. U Kurtu 1 otevřít otevírací dobu a ceník (08:00–22:00, špička 17:00–21:00) — nic ukládat nemusíte, jen ukázat.
4. **Přehled** → u Stromovky najít čekající rezervaci Jany na Kurtu 1 v 09:00 (za 2 dny) a **zamítnout** s důvodem např. `Kurt je v tom čase na údržbě.`
5. V přehledu ověřit, že rezervace spadne mezi **Zamítnuté**, ne mezi běžné zrušené. Obnovit stránku klávesou **F5** a zkontrolovat, že zamítnutí drží.
6. Otevřít novou víceslotovou rezervaci z kroku 3 a **potvrdit** ji.

**Co říct:** Provozovatel spravuje areál i ceník a u rezervace rozliší zamítnutí od storna — po F5 zůstane `cancelledBy = operator_reject`, proto UI dál píše Zamítnutá.

## 5. Návrat na sportovce (~2 min)

**Co naklikat:**

1. Odhlásit, znovu Jana, **Moje rezervace**.
2. Záložka **Historie**: zamítnutá rezervace s důvodem; dříve zrušená sportovcem bez důvodu zamítnutí.
3. **Nadcházející**: otevřít potvrzenou rezervaci za 3 dny v 11:00 → **Zrušit rezervaci** (termín je víc než 24 h dopředu).
4. Historie → u proběhlé rezervace bez hvězdiček **Ohodnotit**, dát např. 4★ a krátký komentář.
5. Otevřít detail Kurtu 1 a ukázat nový průměr a seznam recenzí.

**Co říct:** Sportovec v Moje rezervace vidí stavy, může stornovat včas potvrzený termín a po proběhlé hře přidá hodnocení, které se hned propsí do průměru kurtu.

## 6. Co během dema určitě zdůraznit (byznys pravidla a detaily)

Pokud bude prostor (nebo padne dotaz od vyučující), vypíchnout tyhle body:

- **Historická cena se při změně ceníku nemění:** Cena každého slotu se ukládá v okamžiku vytvoření rezervace do `reservation_slots` (a součet do `reservations`). Když provozovatel později zdraží/zlevní hodinu nebo posune špičku, už existujícím rezervacím zůstane původní cena.
- **Více slotů jako jedna atomická rezervace:** Při výběru více hodin (`startTimeList`) se buď zarezervují všechny sloty najednou, nebo žádný (pokud je jeden z nich už obsazený, minulý nebo mimo otevírací dobu). Stejně tak se při zrušení/zamítnutí uvolní všechny její sloty.
- **Ochrana proti dvojí rezervaci i na úrovni DB:** Unikátní index `uq_reservation_slots_active` nad `(sportsGroundId, date, startTime, activeSlot)` zabrání tomu, aby dva sportovci zarezervovali stejný slot ve stejnou milisekundu.
- **24hodinová lhůta na storno:** Při víceslotové rezervaci se počítá podle začátku nejdřívějšího slotu. U termínů blíž než 24 h systém storno sportovci nepovolí.
- **Rozlišení zamítnutí vs. storna (`cancelledBy`):** Po obnovení stránky (F5) zůstává přesně vidět, jestli rezervaci zamítl provozovatel (`operator_reject`), zrušil provozovatel (`operator_cancel`) nebo stornoval sportovec (`athlete`).
- **Skrytí neaktivního sportoviště:** Neaktivní Kurt 3 se neukáže ve vyhledávání, v detailu ani ve výpisu hodnocení (pro sportovce vrací `404`, vidí ho jen vlastník areálu).
- **Soukromí u hodnocení:** V seznamu recenzí se nevrací interní `athleteId` cizích sportovců (jen u vlastního hodnocení + příznak `isMine`) a při dotazu na `reservationIdList` vidí sportovec jen své rezervace.
- **Jednotné chybové odpovědi a bezpečnost na BE:** Všechny služby (`gateway`, `auth`, `venue`, `booking`, `review`, `audit`) vrací jednotný JSON pro `400/401/403/404/409/500` v češtině bez úniku SQL detailů nebo Express HTML.



## 7. Záložní plán

- **Přihlášení selže:** zkontrolovat `/health` na 4000–4004 a že seed opravdu doběhl; heslo je `Demo1234`.
- **Vyhledávání nic nenajde:** lokalita musí začínat na `Praha`, sport Tenis, datum ne v minulosti; Kurt 3 se záměrně neukazuje.
- **Slot 17:00 / 18:00 je obsazený:** zvolit jiný den nebo 19:00+20:00 na Kurtu 2.
- **Storno hlásí 24 hodin:** rušit jen seedovanou rezervaci za 3 dny v 11:00, ne termín zítřka.
- **Hodnocení nejde:** rezervace musí být v Historii jako Proběhlo; pokud už má hvězdičky, seed spusťte znovu.
- **Opakování dema:** znovu `node db/seed_demo.mjs` — obnoví stavy demo rezervací Jany. Rezervace vytvořené během předchozího běhu zůstanou; živý krok proto dělejte na jiném dni nebo slotu.
- **Když UI zatuhne:** stejný krok ukázat na už naseedovaných datech (víceslotová potvrzená za 4 dny, zamítnutá v historii) a pokračovat.
