// ==========================================
// HODNOCENÍ – POMOCNÉ FUNKCE (US-07)
// ==========================================

// „Petra D.“ – u hodnocení se příjmení zkracuje na iniciálu.
export function shortAthleteName(user) {
  if (!user?.firstName) return 'Sportovec';
  const surnameInitial = user.surName?.[0];
  return surnameInitial ? `${user.firstName} ${surnameInitial}.` : user.firstName;
}

// Číslo hodnocení v češtině: 4,6 místo 4.6.
export function formatAverage(value) {
  return value == null ? '' : value.toLocaleString('cs-CZ', { minimumFractionDigits: 1 });
}

// „19 hodnocení“, „1 hodnocení“, „3 hodnocení“ – české skloňování.
export function ratingCountLabel(count) {
  if (count === 1) return '1 hodnocení';
  return `${count} hodnocení`;
}
