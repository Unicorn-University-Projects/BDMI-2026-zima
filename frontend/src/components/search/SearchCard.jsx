import React, { useState } from 'react';

import DateField from '../common/DateField';
import Icon from '../Icons';
import { SPORT_OPTIONS } from '../../utils/sportOptions';

import '../../styles/search.css';

// ==========================================
// KARTA VYHLEDÁVÁNÍ (1.2)
// ==========================================
//
// Řízená komponenta – hodnoty i jejich změny drží stránka, protože
// kritéria se ukládají do URL. Hlášky o nevyplněných polích jsou ale
// věc formuláře, ne kritérií, takže zůstávají tady.
//
// Sport a lokalitu backend vyžaduje, proto se na ně kontroluje už tady
// a hledání se bez nich nespustí. Datum je povinné také, ale vždy má
// hodnotu, takže se nemá co hlásit.

export default function SearchCard({ values, onChange, onSubmit, disabled, narrow = false }) {
  const [errors, setErrors] = useState({});

  function handleChange(event) {
    const { name, value } = event.target;
    onChange({ ...values, [name]: value });
    setErrors(previous => ({ ...previous, [name]: '' }));
  }

  function validate() {
    const newErrors = {};
    if (!values.sport) {
      newErrors.sport = 'Vyber sport.';
    }
    if (!values.lokalita?.trim()) {
      newErrors.lokalita = 'Zadej lokalitu.';
    }
    return newErrors;
  }

  function handleSubmit(event) {
    event.preventDefault();

    const newErrors = validate();
    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) {
      return;
    }

    onSubmit(values);
  }

  return (
    <form
      className={`search-card ${narrow ? 'narrow' : ''}`}
      onSubmit={handleSubmit}
      noValidate
    >

      <div className="search-field">
        <label htmlFor="search-sport">
          Sport <span className="required">*</span>
        </label>
        <div className={`search-input${errors.sport ? ' invalid' : ''}`}>
          <Icon name="grid" size={16} />
          <select
            id="search-sport"
            name="sport"
            value={values.sport}
            onChange={handleChange}
          >
            {/* Volba „všechny sporty“ tu není, backend sport vyžaduje. */}
            <option value="">Vyber sport</option>
            {SPORT_OPTIONS.map(option => (
              <option key={option.code} value={option.code}>{option.name}</option>
            ))}
          </select>
          <Icon name="chevronDown" size={16} />
        </div>
        {errors.sport && <small className="search-field-error">{errors.sport}</small>}
      </div>

      <div className="search-field">
        <label htmlFor="search-lokalita">
          Lokalita <span className="required">*</span>
        </label>
        <div className={`search-input${errors.lokalita ? ' invalid' : ''}`}>
          <Icon name="pin" size={16} />
          <input
            id="search-lokalita"
            name="lokalita"
            value={values.lokalita}
            onChange={handleChange}
            placeholder="Např. Praha"
          />
        </div>
        {errors.lokalita && <small className="search-field-error">{errors.lokalita}</small>}
      </div>

      {/* Datum má vždy hodnotu (výchozí je dnešek), kontrolovat ho proto
          není co – DateField si navíc nese vlastní search-field. */}
      <DateField
        id="search-datum"
        label="Datum"
        value={values.datum}
        onChange={datum => onChange({ ...values, datum })}
      />

      <button type="submit" className="search-submit" disabled={disabled}>
        <Icon name="search" size={18} />
        Hledat
      </button>

    </form>
  );
}