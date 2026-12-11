# Testování storna rezervace

## Předpoklady

- Backendové služby, API gateway a frontend jsou spuštěné.
- Provozovatel má přístup k areálu a má aktivované sportoviště.
- Jsou připraveni dva účty: jeden sportovec a jeden provozovatel.
- Prostorový slot je nejméně 24 hodin předem pro úspěšné testy sportovce.
- Frontend je dostupný na `http://localhost:5173`.

## Uživatelské testy

### UT-01: Provozovatel zruší potvrzenou rezervaci

1. Přihlaste se jako provozovatel.
2. Otevřete `Přehled` a vyberte rezervaci ve stavu `Potvrzená`.
3. Klikněte na `Zrušit rezervaci`.
4. Nechte důvod prázdný a potvrďte akci.
5. Zadejte důvod, například `Plánovaná údržba kurtu`, a potvrďte akci.

**Očekávaný výsledek**

- Bez důvodu storno nebude provedeno.
- Po zadání důvodu je rezervace ve stavu `Zrušená`.
- Důvod zrušení se zobrazí v detailu rezervace.
- Slot se po obnovení přehledu znovu zobrazí jako volný.

### UT-02: Provozovatel zruší nepotvrzenou rezervaci

1. Přihlaste se jako provozovatel.
2. Otevřete rezervaci ve stavu `Čeká na potvrzení`.
3. Zamítněte rezervaci povinným důvodem.

**Očekávaný výsledek**

- Rezervace přejde do stavu `Zrušená`.
- Důvod zamítnutí je vidět v detailu.
- Slot je znovu dostupný.

### UT-03: Provozovatel nemůže zrušit rezervaci cizího areálu

1. Přihlaste se jako provozovatel vlastník areálu A.
2. Zkuste otevřít nebo zrušit rezervaci areálu B bez oprávnění.

**Očekávaný výsledek**

- Rezervace nebude zrušena.
- UI nedovolí provést akci nebo zobrazí chybový stav `403/Forbidden`.

### UT-04: Sportovec zruší rezervaci více než 24 hodin před začátkem

1. Přihlaste se jako sportovec.
2. Vytvořte rezervaci na slot alespoň 24 hodin dopředu.
3. Zavolejte storno přes API nebo připravené uživatelské rozhraní.

**Očekávaný výsledek**

- Backend vrátí `200`.
- Stav rezervace je `cancelled`.
- Pole `rejectionReason` je u sportovce prázdné.
- Slot je po storno znovu volný.

**Aktuální omezení:** ve frontendové obrazovce `Moje rezervace` zatím pro sportovce není tlačítko storno.

### UT-05: Sportovec nemůže zrušit rezervaci méně než 24 hodin před začátkem

1. Přihlaste se jako sportovec.
2. Vytvořte rezervaci začínající méně než 24 hodin od aktuálního času.
3. Zavolejte storno přes API nebo připravené uživatelské rozhraní.

**Očekávaný výsledek**

- Backend vrátí `409` s kódem `reservation/cancel/tooLate`.
- Rezervace zůstane ve původním stavu.
- Odpověď obsahuje kontaktní údaje areálu.

### UT-06: Opakované storno a storno proběhlé rezervace

1. Zrušte rezervaci.
2. Pokuste se rezervaci zrušit podruhé.
3. Vyberte rezervaci ve stavu `Proběhla` a pokuste se ji zrušit.

**Očekávaný výsledek**

- Oba pokusy vrátí `409` s kódem `reservation/cancel/invalidState`.
- Stav rezervace se nezmění.

### UT-07: Sportovec nemůže zrušit rezervaci jiného sportovce

1. Přihlaste se jako sportovec A.
2. Zkuste zrušit rezervaci vytvořenou sportovcem B.

**Očekávaný výsledek**

- Backend vrátí `403`.
- Rezervace sportovce B zůstane nezměněna.

## Kodové testy

Automatizované testy jsou pokryty následujícími soubory:

- `tests/integration-2026-12-11.test.mjs`
  - storno přes API gateway a vazby mezi Venue, Booking a Gateway,
  - povinný důvod provozovatele,
  - storno sportovcem bez důvodu,
  - odmítnutí storna méně než 24 hodin před začátkem,
  - odmítnutí cizí rezervace a opětovné obsazení uvolněného slotu.
- `services/booking/test/reservation-cancel.test.js`
  - storno sportovcem přesně 24 hodin před začátkem,
  - odmítnutí storna 23 hodin 59 minut před začátkem,
  - uvolnění slotu,
  - opakované storno,
  - storno proběhlé a cizí rezervace,
  - storno provozovatelem s povinným důvodem.
- `tests/integration.test.mjs`
  - storno přes API gateway oběma rolemi,
  - vlastníka areálu a oprávnění,
  - hranici 24 hodin,
  - kontaktní údaje areálu,
  - opětovné obsazení uvolněného slotu.

### Spuštění booking testů

```bash
cd services/booking
npm ci
npm test -- --test-name-pattern=cancel
```

### Spuštění integračního testu storna

```bash
node --test tests/integration-2026-12-11.test.mjs
```
