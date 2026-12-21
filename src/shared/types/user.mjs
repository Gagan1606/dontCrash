/** @typedef {'consumer' | 'producer'} UserRole */
/** @typedef {{id: string, email: string, role: UserRole}} PublicUser */

/** @param {unknown} value @returns {value is UserRole} */
export function isUserRole(value) {
  return value === 'consumer' || value === 'producer';
}
