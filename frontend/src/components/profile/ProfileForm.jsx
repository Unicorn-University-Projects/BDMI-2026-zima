import React, { useCallback, useEffect, useState } from 'react';

import { getMe, updateMe } from '../../calls/auth';
import { PHONE_MAX_LENGTH, validateProfile } from '../../utils/profile';
import KeyValueRow from '../common/KeyValueRow';
import Icon from '../Icons';
import Toast from '../reservationManagement/Toast';
import '../../styles/reservation-management.css';
import '../../styles/profile.css';

const ROLE_NAMES = { athlete: 'Sportovec', operator: 'Provozovatel' };

function toForm(user) {
  return {
    firstName: user.firstName ?? '',
    surName: user.surName ?? '',
    phoneNumber: user.phoneNumber ?? ''
  };
}

export default function ProfileForm({ onSaved }) {
  const [user, setUser] = useState(null);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [loadError, setLoadError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');

  const closeToast = useCallback(() => setToast(''), []);

  useEffect(() => {
    let cancelled = false;

    getMe()
      .then(loaded => {
        if (cancelled) return;
        setUser(loaded);
        setForm(toForm(loaded));
      })
      .catch(() => {
        if (!cancelled) setLoadError('Profil se nepodařilo načíst. Zkus to prosím později.');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  function handleChange(event) {
    const { name, value } = event.target;
    setForm(previous => ({ ...previous, [name]: value }));
    setErrors(previous => ({ ...previous, [name]: '' }));
    setSubmitError('');
  }

  async function handleSubmit(event) {
    event.preventDefault();

    const newErrors = validateProfile(form);
    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) return;

    setSaving(true);
    setSubmitError('');
    setToast('');
    try {
      const updated = await updateMe({
        firstName: form.firstName.trim(),
        surName: form.surName.trim(),
        phoneNumber: form.phoneNumber.trim() || null
      });
      setUser(updated);
      setForm(toForm(updated));
      setToast('Profil je uložený.');
      onSaved?.(updated);
    } catch (e) {
      const invalidFields = e.params?.invalidFields ?? [];
      if (e.code === 'user/update/invalidDtoIn' && invalidFields.length > 0) {
        setErrors(Object.fromEntries(
          invalidFields.map(field => [field, 'Toto pole není vyplněné správně.'])
        ));
        setSubmitError('Oprav vyznačená pole a zkus to znovu.');
      } else {
        setSubmitError(e.message || 'Profil se nepodařilo uložit.');
      }
    } finally {
      setSaving(false);
    }
  }

  function renderField({ name, label, required = false, icon, ...inputProps }) {
    const errorId = `profile-${name}-error`;

    return (
      <div className="venue-field">
        <label htmlFor={`profile-${name}`}>
          {label} {required ? <span className="required">*</span> : '(nepovinné)'}
        </label>

        <div className={`venue-input ${errors[name] ? 'invalid' : ''}`}>
          {icon && <Icon name={icon} size={17} />}
          <input
            id={`profile-${name}`}
            name={name}
            value={form[name]}
            onChange={handleChange}
            aria-invalid={Boolean(errors[name])}
            aria-describedby={errors[name] ? errorId : undefined}
            {...inputProps}
          />
        </div>

        {errors[name] && (
          <small id={errorId} className="venue-error">{errors[name]}</small>
        )}
      </div>
    );
  }

  return (
    <div className="venue-form-page">
      <header className="venue-form-heading">
        <h1>Můj profil</h1>
        <p>Uprav si jméno a telefon.</p>
      </header>

      {loadError && <p role="alert">{loadError}</p>}
      {!loadError && !form && <p role="status">Načítám profil…</p>}

      {form && (
        <form className="venue-form" onSubmit={handleSubmit} noValidate>
          <div className="venue-form-card">
            <section className="venue-form-section">
              <h2>Osobní údaje</h2>

              <div className="venue-contact-row">
                {renderField({
                  name: 'firstName',
                  label: 'Jméno',
                  required: true,
                  type: 'text',
                  autoComplete: 'given-name',
                  maxLength: 100
                })}
                {renderField({
                  name: 'surName',
                  label: 'Příjmení',
                  required: true,
                  type: 'text',
                  autoComplete: 'family-name',
                  maxLength: 100
                })}
              </div>

              {renderField({
                name: 'phoneNumber',
                label: 'Telefon',
                icon: 'phone',
                type: 'tel',
                autoComplete: 'tel',
                placeholder: '+420 777 123 456',
                maxLength: PHONE_MAX_LENGTH
              })}
            </section>

            <section className="venue-form-section">
              <h2>Účet</h2>
              <dl className="profile-account">
                <KeyValueRow label="E-mail" value={user.email} />
                <KeyValueRow label="Role" value={ROLE_NAMES[user.role] ?? ''} />
              </dl>
              <p className="venue-note-help">E-mail a roli nejde změnit.</p>
            </section>

            {submitError && (
              <div className="venue-submit-error" role="alert">{submitError}</div>
            )}
          </div>

          <div className="venue-form-actions">
            <button type="submit" className="ps-btn ps-btn-primary" disabled={saving}>
              {saving ? 'Ukládám…' : 'Uložit změny'}
            </button>
          </div>
        </form>
      )}

      <Toast message={toast} onClose={closeToast} />
    </div>
  );
}
