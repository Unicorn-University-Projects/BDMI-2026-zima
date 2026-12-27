const PHONE_PATTERN = /^\+?(?:[\s()-]*\d){9,}[\s()-]*$/;

export const PHONE_MAX_LENGTH = 21;

export function validateProfile({ firstName, surName, phoneNumber }) {
  const errors = {};

  if (!firstName.trim()) {
    errors.firstName = 'Vyplň jméno.';
  }

  if (!surName.trim()) {
    errors.surName = 'Vyplň příjmení.';
  }

  const phone = phoneNumber.trim();
  if (phone && (phone.length > PHONE_MAX_LENGTH || !PHONE_PATTERN.test(phone))) {
    errors.phoneNumber = 'Zadej platné telefonní číslo, např. +420 777 123 456.';
  }

  return errors;
}
