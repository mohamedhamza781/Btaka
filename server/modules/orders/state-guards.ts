/**
 * Which order states each privileged action may start from. Delivered and
 * cancelled orders are terminal for every action.
 */
export type GuardedStatus =
  | "CREATED"
  | "AWAITING_COURIER_ASSIGNMENT"
  | "COURIER_ASSIGNED"
  | "PARCEL_PICKED_UP"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "DELIVERY_FAILED"
  | "CANCELLED";

const BEFORE_PICKUP: GuardedStatus[] = [
  "CREATED",
  "AWAITING_COURIER_ASSIGNMENT",
  "COURIER_ASSIGNED",
];

const OPEN: GuardedStatus[] = [
  ...BEFORE_PICKUP,
  "PARCEL_PICKED_UP",
  "OUT_FOR_DELIVERY",
  "DELIVERY_FAILED",
];

export const ALLOWED_FROM = {
  courierAccept: BEFORE_PICKUP,
  courierRespond: ["COURIER_ASSIGNED"],
  courierFail: ["COURIER_ASSIGNED", "PARCEL_PICKED_UP", "OUT_FOR_DELIVERY"],
  // A picked-up parcel is with its courier; a failed delivery goes through resolveIssue.
  assign: BEFORE_PICKUP,
  opsApprove: BEFORE_PICKUP,
  opsReject: BEFORE_PICKUP,
  resolveIssue: OPEN,
  returnToSender: OPEN,
} satisfies Record<string, GuardedStatus[]>;

export type GuardedAction = keyof typeof ALLOWED_FROM;

/** Delivery stages in order, once a courier is assigned. */
const DELIVERY_STAGES: GuardedStatus[] = [
  "COURIER_ASSIGNED",
  "PARCEL_PICKED_UP",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export const STAFF_STAGES = [
  "PARCEL_PICKED_UP",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "DELIVERY_FAILED",
] as const;
export type StaffStage = (typeof STAFF_STAGES)[number];

/** Whether staff may record this stage: forward only, or a failed delivery (Story 26). */
export function canSetStage(from: string, to: StaffStage): boolean {
  const current = DELIVERY_STAGES.indexOf(from as GuardedStatus);
  if (current < 0 || from === "DELIVERED") return false;
  return to === "DELIVERY_FAILED" || DELIVERY_STAGES.indexOf(to) > current;
}

export function canAct(action: GuardedAction, status: string): boolean {
  return (ALLOWED_FROM[action] as string[]).includes(status);
}
