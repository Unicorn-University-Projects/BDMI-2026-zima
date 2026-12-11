import { useEffect, useState } from 'react';

import { listRatingsBySportsGround } from '../../calls/ratings';

// ==========================================
// HODNOCENÍ JEDNOHO SPORTOVIŠTĚ (US-07)
// ==========================================
//
// Detail sportoviště ukazuje průměr na dvou místech – u štítků i nad
// výpisem ukázek. Načítá se proto jednou tady a výsledek se předá obojímu.
//
// Hodnocení je jen doplněk obrazovky: chyba se nehlásí a vrací se null,
// takže nedostupná review service detail nepoloží.

export default function useSportsGroundRatings(sportsGroundId) {
  const [data, setData] = useState(null);

  useEffect(() => {
    if (!sportsGroundId) return undefined;

    const controller = new AbortController();

    listRatingsBySportsGround(sportsGroundId, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch(() => {});

    return () => controller.abort();
  }, [sportsGroundId]);

  return data;
}
