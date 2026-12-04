import React from 'react';
import { Link } from 'react-router-dom';

import { athleteName, cellFor, dayLongLabel } from '../../utils/reservationManagement';

// ==========================================
// OBSAZENOST – MŘÍŽKA SPORTOVIŠŤ × HODINY
// ==========================================
//
// Potvrzená rezervace je plná fialová, čekající má přerušovaný rámeček,
// volná hodina je světlá. Hodiny mimo otevírací dobu jsou zašedlé.
// Obsazená buňka je odkaz na detail rezervace.

const CELL_LABELS = {
  confirmed: 'potvrzená',
  created: 'čeká na potvrzení',
  free: 'volno',
  closed: 'zavřeno'
};

export default function OccupancyGrid({ sportsGrounds, hours, date, reservations, detailQuery }) {
  return (
    <section className="rm-card rm-grid-card" aria-label={`Obsazenost ${dayLongLabel(date)}`}>
      <div className="rm-grid-head">
        <h2>Obsazenost · {dayLongLabel(date)}</h2>

        <ul className="rm-legend">
          <li><span className="rm-legend-box confirmed" />Potvrzená</li>
          <li><span className="rm-legend-box created" />Čeká na potvrzení</li>
          <li><span className="rm-legend-box free" />Volno</li>
        </ul>
      </div>

      {sportsGrounds.length === 0 ? (
        <p className="rm-empty">V areálu zatím není žádné sportoviště.</p>
      ) : (
        <div className="rm-grid-scroll">
          <div className="rm-grid" style={{ '--rm-cols': hours.length }}>
            <div className="rm-grid-corner" />
            {hours.map(hour => (
              <div key={hour} className="rm-grid-hour">{hour}</div>
            ))}

            {sportsGrounds.map(ground => (
              <React.Fragment key={ground.id}>
                <div className="rm-grid-name" title={ground.name}>{ground.name}</div>

                {hours.map(hour => {
                  const cell = cellFor(ground, date, hour, reservations);
                  const label = `${ground.name}, ${hour}:00, ${CELL_LABELS[cell.status]}`;

                  if (cell.reservation) {
                    return (
                      <Link
                        key={hour}
                        to={`/prehled/rezervace/${cell.reservation.id}${detailQuery}`}
                        className={`rm-cell ${cell.status}`}
                        aria-label={`${label}, ${athleteName(cell.reservation)}`}
                        title={athleteName(cell.reservation)}
                      />
                    );
                  }

                  return (
                    <div
                      key={hour}
                      className={`rm-cell ${cell.status}`}
                      role="img"
                      aria-label={label}
                    />
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
