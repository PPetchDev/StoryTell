/** The door somebody just took out of a painted Room or into one, so that the next Room, of either kind, goes on from its last words until it has come. It stays set after that, so it speaks only for the Place it leads to. */
export const leaving: { through: { from: number; toPlaceId: number; to: string } | null } = { through: null };
