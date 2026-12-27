const FIELD_ERRORS = {
  firstName: 'Vyplň jméno.',
  surName: 'Vyplň příjmení.',
  email: 'Zadej celý e-mail, např. petra@email.cz.',
  password: 'Heslo musí mít 8 až 72 znaků.'
};

export function accountFieldErrors(invalidFields = []) {
  return Object.fromEntries(
    Object.entries(FIELD_ERRORS).filter(([field]) => invalidFields.includes(field))
  );
}
