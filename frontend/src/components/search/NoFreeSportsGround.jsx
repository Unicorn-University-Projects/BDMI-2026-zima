import React from "react";

import Icon from "../Icons";
import { formatShortDate, fromIsoDate } from "../../utils/searchParams";
import { SPORT_OPTIONS } from "../../utils/sportOptions";

const dateFormatter = new Intl.DateTimeFormat("cs-CZ", {
  weekday: "long",
  day: "numeric",
  month: "numeric",
});

export default function NoFreeSportsGround({
  sport,
  datum,
  lokalita,
  nextFreeDate,
  onPickDate,
  onEditSearch,
  onEditLocation,
}) {
  const sportName =
    SPORT_OPTIONS.find((option) => option.code === sport)?.name ?? sport;
  const date = fromIsoDate(datum);
  const title = [sportName, lokalita, date && dateFormatter.format(date)]
    .filter(Boolean)
    .join(" · ");

  return (
    <section className="search-empty">
      <button
        type="button"
        className="search-empty-link"
        onClick={onEditSearch}
      >
        ← Upravit hledání
      </button>

      <h1 className="search-empty-title">{title}</h1>

      <div className="search-empty-message" role="status">
        <Icon name="info" size={22} />
        <p>Pro zadaná kritéria nejsou k dispozici žádná volná sportoviště.</p>
      </div>

      <h2>Zkus upravit hledání</h2>

      <div className="search-empty-actions">
        {nextFreeDate && (
          <button
            type="button"
            className="search-submit"
            onClick={() => onPickDate(nextFreeDate)}
          >
            Nejbližší den s volnem: {formatShortDate(nextFreeDate)}
          </button>
        )}

        <button
          type="button"
          className="search-btn-outline"
          onClick={onEditLocation}
        >
          Změnit lokalitu
        </button>

        <button
          type="button"
          className="search-empty-link"
          onClick={onEditSearch}
        >
          Změnit sport nebo datum
        </button>
      </div>
    </section>
  );
}
