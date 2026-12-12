/** New buildings and upgrades share the same construction slots. */
export function constructionQueueLimit(premium: boolean) {
  return premium ? 3 : 2;
}

export function constructionQueue(buildings: readonly { status: string }[], premium: boolean) {
  // A local clock reaching zero doesn't confirm that the server has released the slot.
  const count = buildings.filter(({ status }) => status === 'building' || status === 'upgrading').length;
  const limit = constructionQueueLimit(premium);
  return { count, limit, full: count >= limit };
}

export function creditSource(buildings: readonly { type: string; status: string }[]) {
  return buildings.some(b => b.type === 'trade_hub' && b.status === 'active')
    ? { action: 'contracts', label: 'К контрактам' }
    : { action: 'daily', label: 'К заданиям' };
}
