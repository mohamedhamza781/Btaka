/**
 * A store's standard parcel is first carried to a sorting point; that courier never learns who the final
 * recipient is. Delivery couriers meet the recipient later, from the sorting point.
 */
export function isPickupLeg(row: { serviceType: string; sortingStage?: string | null }): boolean {
  return row.serviceType !== "EXPRESS" && (!row.sortingStage || row.sortingStage === "PICKUP_FOR_SORTING");
}
