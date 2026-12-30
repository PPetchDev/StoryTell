/**
 * Spec: "Story clock". Where a Chat's story is in the day, in order through it.
 * In a file without an entity, so the web's tests can read a painted Room without the database's classes.
 */
export const TIMES_OF_DAY = ['dawn', 'morning', 'noon', 'afternoon', 'evening', 'night'] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];
