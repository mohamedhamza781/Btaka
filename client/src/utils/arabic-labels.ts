/** Arabic labels for order states, timeline notes and audit actions shown to staff. */

const ORDER_STATUS: Record<string, string> = {
  CREATED: "جديد",
  AWAITING_COURIER_ASSIGNMENT: "بانتظار المندوب",
  COURIER_ASSIGNED: "تم تعيين مندوب",
  PARCEL_PICKED_UP: "تم الاستلام",
  PICKED_UP: "تم الاستلام",
  OUT_FOR_DELIVERY: "في الطريق للتسليم",
  DELIVERED: "تم التسليم",
  DELIVERY_FAILED: "تعذر التسليم",
  RETURNED_TO_SENDER: "مرتجع للمُرسِل",
  CANCELLED: "ملغي",
};

/** A cancelled order whose parcel went back to its sender is shown as returned as well as cancelled. */
export function isReturnedParcel(order: { status?: string | null; failureReason?: string | null }): boolean {
  return order.status === "CANCELLED" && (order.failureReason ?? "").includes("الإعادة");
}

export const RETURNED_CANCELLED_AR = "مرتجع / ملغي";

/** Never shows an English status code: unknown values read as "غير معروف". */
export function orderStatusAr(status: string | null | undefined): string {
  if (!status) return "—";
  return ORDER_STATUS[status] ?? "غير معروف";
}

const NOTES: Record<string, string> = {
  "Ops approved parcel order": "تمت الموافقة على الطلب من العمليات",
  "Cancelled by customer": "تم إلغاء الطلب من قِبل العميل",
  "Accepted by courier": "قبل المندوب الطلب",
  "Created by staff": "أنشأه موظف",
  "Returned to sender/merchant by Ops": "أُعيد الطرد للمُرسِل أو المتجر من العمليات",
  "Accepted on behalf of the courier by Operations": "قبلت العمليات الطلب نيابة عن المندوب",
  "Broadcasted to all active couriers (first to accept wins)": "أُرسل الطلب لجميع المناديب المتاحين (أول من يقبل يأخذه)",
};

/** Notes written before the server moved to Arabic still read correctly in old timelines. */
export function timelineNoteAr(note?: string | null): string | null {
  if (!note) return null;
  if (NOTES[note]) return NOTES[note];
  if (note.startsWith("Assigned to ") && note.includes("awaiting driver acceptance")) {
    return `تم إسناد الطلب إلى ${note.replace("Assigned to ", "").split(" — ")[0]} — بانتظار قبول السائق`;
  }
  const hub = /^Handed to the sorting centre(?: \((.+)\))? by the courier$/.exec(note);
  if (hub) return `سلّم المندوب الطرد إلى نقطة الفرز${hub[1] ? ` (${hub[1]})` : ""}`;
  return note;
}

const AUDIT_ACTIONS: Record<string, string> = {
  DISPATCH_ASSIGN_COURIER: "تعيين مندوب توصيل للطلب",
  DISPATCH_BROADCAST_OFFER: "إرسال عرض الطلب لجميع المناديب",
  REFUND_DECISION: "قرار استرداد مالي",
  COD_SETTLEMENT_RECEIVED: "استلام وتصفير عهدة التحصيل النقدي",
  DRIVER_PAYOUT_APPROVED: "اعتماد صرف مستحقات السائق",
  MERCHANT_SETTLEMENT_COMPLETED: "تسوية مستحقات المتجر",
  OPS_APPROVED: "موافقة العمليات على الطلب",
  OPS_REJECTED: "رفض الطلب من العمليات",
  PRICING_UPDATED: "تحديث قواعد التسعير",
  INTAKE_UPDATED: "تحديث حالة استقبال الطلبات",
  PAYMENT_CONFIRMED: "تأكيد استلام الدفع",
  PAYMENT_REJECTED: "رفض إشعار الدفع",
  CANCEL_REQUEST_DECISION: "قرار طلب إلغاء",
  STAFF_UPDATED: "تحديث بيانات وصلاحيات الموظف",
  COMPLAINT_REPLIED: "الرد على شكوى عميل",
  B2B_SORTING_STAGE: "تحديث مرحلة الفرز",
  COURIER_ACCEPT_ON_BEHALF: "قبول الطلب نيابة عن المندوب",
  COURIER_DEDUCTION_RECORDED: "تسجيل خصم على مندوب",
  COURIER_DEDUCTION_VOIDED: "إلغاء خصم على مندوب",
  COURIER_REQUEST_DECIDED: "قرار على طلب مندوب",
  COURIER_REJECT_APPROVED: "الموافقة على اعتذار المندوب عن الطلب",
  COURIER_REJECT_DENIED: "رفض اعتذار المندوب عن الطلب",
  DISCOUNT_CODE_CREATED: "إنشاء كود خصم",
  DISCOUNT_CODE_ENABLED: "تفعيل كود خصم",
  DISCOUNT_CODE_DISABLED: "إيقاف كود خصم",
  ORDER_ADDRESS_REPRICED: "تعديل عنوان الطلب وإعادة التسعير",
  ORDER_FEE_SET: "تحديد سعر التوصيل للمتجر",
  ORDER_REDIRECTED: "تحويل الطلب لمندوب آخر",
  ORDER_STAGE_SET: "تعديل مرحلة الطلب من العمليات",
  STAFF_CANCEL_ORDER: "إلغاء الطلب من الموظف",
};

export function auditActionAr(action: string): string {
  return AUDIT_ACTIONS[action] ?? "عملية إدارية";
}
