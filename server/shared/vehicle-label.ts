/** Arabic display label of a courier vehicle type; couriers are told apart by type, not by a vehicle name. */
const VEHICLE_LABELS_AR: Record<string, string> = {
  BICYCLE: "دراجة هوائية",
  ELECTRIC_BIKE: "دراجة كهربائية",
  CAR: "سيارة",
  VAN: "فان",
  PICKUP_TRUCK: "بيك أب",
};

export function vehicleLabelAr(vehicleType: string | null | undefined): string {
  return vehicleType ? (VEHICLE_LABELS_AR[vehicleType] ?? vehicleType) : "";
}
