export type ComplaintStatus =
  | "NEW"
  | "IN_PROGRESS"
  | "AWAITING_CUSTOMER"
  | "CLOSED";

export interface ComplaintReply {
  replyId: string;
  authorRole: "CUSTOMER" | "ADMIN";
  message: string;
  createdAt: Date;
}

export interface Complaint {
  complaintId: string;
  customerId: string;
  orderId: string | null;
  message: string;
  status: ComplaintStatus;
  replies: ComplaintReply[];
  createdAt: Date;
}

export interface ComplaintRepository {
  save(complaint: Complaint): Promise<void>;
  findById(complaintId: string): Promise<Complaint | null>;
}

export type NotificationChannel = "IN_APP" | "WHATSAPP" | "SMS";

export interface NotificationMessage {
  recipientId: string;
  event: string;
  bodyAr: string;
  channels: readonly NotificationChannel[];
}

export interface NotificationPort {
  send(channel: NotificationChannel, message: NotificationMessage): Promise<void>;
}

export type ComplaintResult =
  | { ok: true; complaint: Complaint }
  | {
      ok: false;
      error: "InvalidMessage" | "NotFound" | "InvalidStatusTransition";
      messageAr: string;
      messageEn: string;
    };

const ALLOWED_COMPLAINT_TRANSITIONS: Record<
  ComplaintStatus,
  readonly ComplaintStatus[]
> = {
  NEW: ["IN_PROGRESS", "AWAITING_CUSTOMER", "CLOSED"],
  IN_PROGRESS: ["AWAITING_CUSTOMER", "CLOSED"],
  AWAITING_CUSTOMER: ["IN_PROGRESS", "CLOSED"],
  CLOSED: [],
};

/**
 * Submits a text-only customer complaint optionally linked to an order (AC 5.3).
 */
export async function submitTextComplaint(
  deps: {
    complaints: ComplaintRepository;
    nextId: (p: string) => string;
    now: () => Date;
  },
  input: { customerId: string; orderId?: string | null; message: string },
): Promise<ComplaintResult> {
  if (input.message.trim().length === 0) {
    return {
      ok: false,
      error: "InvalidMessage",
      messageAr: "يرجى كتابة نص الشكوى",
      messageEn: "Complaint message is required",
    };
  }

  const complaint: Complaint = {
    complaintId: deps.nextId("cmp"),
    customerId: input.customerId,
    orderId: input.orderId ?? null,
    message: input.message.trim(),
    status: "NEW",
    replies: [],
    createdAt: deps.now(),
  };

  await deps.complaints.save(complaint);
  return { ok: true, complaint };
}

/**
 * Updates complaint status and records an Admin reply (AC 5.3).
 */
export async function adminUpdateComplaint(
  deps: {
    complaints: ComplaintRepository;
    nextId: (p: string) => string;
    now: () => Date;
  },
  input: {
    complaintId: string;
    nextStatus: ComplaintStatus;
    replyMessage: string;
  },
): Promise<ComplaintResult> {
  const existing = await deps.complaints.findById(input.complaintId);
  if (!existing) {
    return {
      ok: false,
      error: "NotFound",
      messageAr: "الشكوى غير موجودة",
      messageEn: "Complaint not found",
    };
  }

  if (!ALLOWED_COMPLAINT_TRANSITIONS[existing.status].includes(input.nextStatus)) {
    return {
      ok: false,
      error: "InvalidStatusTransition",
      messageAr: "لا يمكن الانتقال إلى الحالة المطلوبة للشكوى",
      messageEn: `Cannot transition complaint from ${existing.status} to ${input.nextStatus}`,
    };
  }

  const updated: Complaint = {
    ...existing,
    status: input.nextStatus,
    replies:
      input.replyMessage.trim().length > 0
        ? [
            ...existing.replies,
            {
              replyId: deps.nextId("rep"),
              authorRole: "ADMIN",
              message: input.replyMessage.trim(),
              createdAt: deps.now(),
            },
          ]
        : existing.replies,
  };

  await deps.complaints.save(updated);
  return { ok: true, complaint: updated };
}

/**
 * Dispatches notifications across configured channels via NotificationPort (AC 5.4).
 */
export async function dispatchEventNotifications(
  port: NotificationPort,
  message: NotificationMessage,
): Promise<{ sentChannels: NotificationChannel[] }> {
  const sentChannels: NotificationChannel[] = [];
  for (const channel of message.channels) {
    await port.send(channel, message);
    sentChannels.push(channel);
  }
  return { sentChannels };
}

/**
 * Identity for an unauthenticated complaint. Only `guest_<phone>` is accepted from
 * the client, so a guest can never file under a registered account.
 */
export function guestCustomerId(claimed: unknown): string {
  const value = String(claimed ?? "");
  return /^guest_(\d{7,15}|anon)$/.test(value) ? value : "guest_anon";
}
