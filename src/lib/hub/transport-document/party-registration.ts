export function formatPartyRegistration(value: string) {
  const number = value.trim().toUpperCase();
  const compact = number.replace(/[\s+.-]/g,'');
  if (!compact || /^0+$/.test(compact)) return '';
  const swedish = /^(\d{6}|\d{8})(\d{4})$/.exec(number.replace(/[\s+-]/g,''));
  if (swedish) return swedish[1] + (number.includes('+') ? '+' : '-') + swedish[2];
  return /^(?=.*\d)[A-Z0-9 .-]{3,30}$/.test(number) ? number : '';
}
