// Presentation metadata only. Legacy collectives keep the choir interface.
export const COLLECTIVE_TYPES = ['choir', 'orchestra', 'children', 'youth', 'other'];
export const validCollectiveType = value => COLLECTIVE_TYPES.includes(value);
export function collectiveType(value) {
 const type = typeof value === 'string' ? value : value?.collectiveType;
 return validCollectiveType(type) ? type : 'choir';
}
