import React from 'react';

import Icon from '../Icons';
import { dayOfMonth, shortDayName } from '../../utils/slotDates';

// ==========================================
// TÝDEN – PŘEPÍNAČ DNŮ (Po–Ne)
// ==========================================
//
// Šipky po stranách posouvají o týden, v návrhu nejsou, ale bez nich by
// provozovatel neviděl jiný týden než ten dnešní.

export default function WeekStrip({ days, selected, today, onSelect, onPrevWeek, onNextWeek }) {
  return (
    <div className="rm-week">
      <button
        type="button"
        className="rm-week-arrow"
        onClick={onPrevWeek}
        aria-label="Předchozí týden"
      >
        <Icon name="arrow" size={18} />
      </button>

      <div className="rm-week-days">
        {days.map(day => (
          <button
            type="button"
            key={day}
            className={`rm-week-day${day === selected ? ' active' : ''}${day === today ? ' today' : ''}`}
            aria-pressed={day === selected}
            onClick={() => onSelect(day)}
          >
            <small>{shortDayName(day)}</small>
            <strong>{dayOfMonth(day)}</strong>
          </button>
        ))}
      </div>

      <button
        type="button"
        className="rm-week-arrow next"
        onClick={onNextWeek}
        aria-label="Následující týden"
      >
        <Icon name="arrow" size={18} />
      </button>
    </div>
  );
}
