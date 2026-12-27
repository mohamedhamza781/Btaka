/** What a store sees for one of its orders: stages that depend on whether the order is urgent or normal. */
export interface MerchantStageOrder {
  status: string;
  serviceType?: string;
  sortingStage?: string | null;
  opsStatus?: string;
  opsNote?: string | null;
  courierAccept?: string;
  failureReason?: string | null;
  feeAmount: number;
  assignedCourier?: { name: string } | null;
}

export interface MerchantStageInfo {
  /** The stages of this kind of order, in order. */
  steps: string[];
  /** How many stages are finished. */
  done: number;
  /** The stage in progress (or the final state). */
  headline: string;
  /** One line telling the store what is happening or what is awaited. */
  detail: string;
  tone: "waiting" | "progress" | "done" | "stopped";
}

const EXPRESS_STEPS = ["قبول الطلب", "استلام الطرد من المتجر", "في الطريق للزبون", "تم التسليم للزبون"];
const NORMAL_STEPS = [
  "قبول الطلب",
  "استلام الطرد من المتجر",
  "وصول مركز الفرز",
  "في الطريق للزبون",
  "تم التسليم للزبون",
];

export function merchantStageInfo(o: MerchantStageOrder): MerchantStageInfo {
  const express = o.serviceType === "EXPRESS";
  const steps = express ? EXPRESS_STEPS : NORMAL_STEPS;

  if (o.opsStatus === "REJECTED") {
    return { steps, done: 0, headline: "تم رفض الطلب", detail: o.opsNote || "تواصل مع العمليات لمعرفة السبب", tone: "stopped" };
  }
  if (o.status === "CANCELLED") {
    // A parcel that went back to the store is shown as returned as well as cancelled.
    if ((o.failureReason ?? "").includes("الإعادة")) {
      return { steps, done: 0, headline: "مرتجع / ملغي", detail: "أُعيد الطرد إلى المتجر", tone: "stopped" };
    }
    return { steps, done: 0, headline: "ملغي", detail: "تم إلغاء هذا الطلب", tone: "stopped" };
  }
  if (o.status === "DELIVERY_FAILED") {
    return {
      steps,
      done: 0,
      headline: "تعذر التسليم",
      detail: o.failureReason || "تتابع العمليات إرجاع الطرد إليك",
      tone: "stopped",
    };
  }
  if (o.status === "DELIVERED") {
    return { steps, done: steps.length, headline: "تم التسليم للزبون", detail: "اكتمل التوصيل", tone: "done" };
  }

  const approved = o.opsStatus
    ? o.opsStatus === "APPROVED"
    : o.status !== "CREATED" && o.status !== "AWAITING_COURIER_ASSIGNMENT";
  if (!approved) {
    return {
      steps,
      done: 0,
      headline: o.feeAmount <= 0 ? "بانتظار تحديد السعر" : "بانتظار موافقة العمليات",
      detail:
        o.feeAmount <= 0
          ? "تحدد العمليات سعر التوصيل ثم توافق على الطلب"
          : "تراجع العمليات الطلب وتوافق عليه",
      tone: "waiting",
    };
  }

  const pickedUp = o.status === "PARCEL_PICKED_UP" || o.status === "OUT_FOR_DELIVERY";
  const accepted = o.courierAccept === "ACCEPTED" || (o.courierAccept === undefined && Boolean(o.assignedCourier));
  const name = o.assignedCourier?.name;
  const courierLine = (going: string): string =>
    o.assignedCourier
      ? accepted
        ? `المندوب ${name} ${going}`
        : `بانتظار قبول المندوب ${name}`
      : "بانتظار تعيين مندوب";

  if (express) {
    if (pickedUp) {
      return { steps, done: 2, headline: steps[2], detail: `المندوب ${name ?? ""} في الطريق لتسليم الطرد`.replace("  ", " "), tone: "progress" };
    }
    return { steps, done: 1, headline: steps[1], detail: courierLine("في الطريق إليك لاستلام الطرد"), tone: "progress" };
  }

  // Normal order: store, then the sorting centre, then the customer.
  if (o.sortingStage === "SORTED_FOR_DELIVERY" || o.sortingStage === "IN_SORTING_CENTER") {
    if (pickedUp) {
      return { steps, done: 3, headline: steps[3], detail: `المندوب ${name ?? ""} في الطريق لتسليم الطرد`.replace("  ", " "), tone: "progress" };
    }
    if (o.sortingStage === "SORTED_FOR_DELIVERY" && o.assignedCourier) {
      return {
        steps,
        done: 3,
        headline: steps[3],
        detail: accepted ? `المندوب ${name} في الطريق لاستلامه من الفرز` : `بانتظار قبول المندوب ${name}`,
        tone: "progress",
      };
    }
    return { steps, done: 3, headline: "في مركز الفرز", detail: "بانتظار توزيعه على مندوب توصيل حسب المنطقة", tone: "progress" };
  }
  if (pickedUp) {
    return { steps, done: 2, headline: "في الطريق لمركز الفرز", detail: `المندوب ${name ?? ""} يوصل الطرد لمركز الفرز`.replace("  ", " "), tone: "progress" };
  }
  if (o.sortingStage === "PICKUP_FOR_SORTING" || o.assignedCourier) {
    return { steps, done: 1, headline: steps[1], detail: courierLine("في الطريق إليك لاستلام الطرد"), tone: "progress" };
  }
  return { steps, done: 1, headline: steps[1], detail: "بانتظار توجيه العمليات لمندوب الاستلام", tone: "waiting" };
}
