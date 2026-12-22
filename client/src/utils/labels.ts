/** Arabic names for values the API returns as codes. */
const label = (map: Record<string, string>) => (code: string) => map[code] ?? code;

export const orderStatusLabel = label({
  CREATED: "طلب جديد",
  AWAITING_COURIER_ASSIGNMENT: "بانتظار تعيين سائق",
  COURIER_ASSIGNED: "تم تعيين سائق",
  PARCEL_PICKED_UP: "تم استلام الطرد",
  OUT_FOR_DELIVERY: "في الطريق",
  DELIVERED: "تم التوصيل والتسليم",
  DELIVERY_FAILED: "تعذر التسليم",
  CANCELLED: "ملغي",
});

export const complaintStatusLabel = label({
  NEW: "جديدة",
  IN_PROGRESS: "قيد المعالجة",
  AWAITING_CUSTOMER: "بانتظار الزبون",
  CLOSED: "مغلقة",
});

export const governorateLabel = label({
  NORTH_GAZA: "شمال غزة",
  GAZA: "غزة",
  MIDDLE_AREA: "الوسطى",
  KHAN_YUNIS: "خان يونس",
  RAFAH: "رفح",
});
