import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import type { BoardCourier, BoardOrder } from "./OrderBoard.tsx";
import { useNotify } from "./NotificationProvider.tsx";

import type { SortingHubItem } from "./SortingHubsCard.tsx";

interface SortingCenterPanelProps {
  orders: BoardOrder[];
  couriers: BoardCourier[];
  sortingHubs?: SortingHubItem[];
  canAssign: boolean;
  onChanged: () => Promise<void> | void;
  /** The driver commission saved in the pricing settings; shown as the fee used when none is typed. */
  commissionPct?: number | null;
}

const DEFAULT_HUBS: SortingHubItem[] = [
  { id: "hub_1", name: "غزة", governorate: "GAZA", isActive: true },
  { id: "hub_2", name: "خانيونس", governorate: "KHAN_YUNIS", isActive: true },
  { id: "hub_3", name: "الوسطى", governorate: "MIDDLE_AREA", isActive: true },
];

/** Matches a courier's zone against a hub or area name (e.g. "خانيونس — البلد" matches "خانيونس"). */
function courierMatchesArea(courierZone: string, areaOrHub: string): boolean {
  const cz = courierZone.trim();
  const target = areaOrHub.trim();
  if (!cz || !target) return true;
  return cz.includes(target) || target.includes(cz);
}

/** Couriers of the area come first; the rest stay selectable unless the strict filter is on. */
type FeeMode = "PERCENT" | "FIXED";

/**
 * How one order's courier is paid, as a stable grouping key: "pct" for the saved commission share,
 * the amount for a fixed fee, "bad" while a fixed fee is blank or not above zero.
 */
function feeKey(mode: FeeMode, raw: string | undefined): string {
  if (mode === "PERCENT") return "pct";
  const n = Number((raw ?? "").trim());
  return (raw ?? "").trim() !== "" && Number.isFinite(n) && n > 0 ? String(n) : "bad";
}

/** What the courier gets for the order in the saved commission share, as text. */
function percentAmountText(order: { quote?: { feeAmount: number } | null }, pct?: number | null): string {
  const fee = order.quote?.feeAmount ?? 0;
  if (typeof pct !== "number") return "نسبة العمولة المحفوظة";
  return fee > 0 ? `${Math.round(fee * pct) / 100} ₪ (${pct}%)` : `${pct}% من أجرة التوصيل`;
}

/** Per order: pay the saved commission share, or a fee typed for this order. */
function FeeChoice({
  mode,
  value,
  onMode,
  onValue,
  order,
  pct,
}: {
  mode: FeeMode;
  value: string | undefined;
  onMode: (m: FeeMode) => void;
  onValue: (v: string) => void;
  order: { quote?: { feeAmount: number } | null };
  pct?: number | null;
}) {
  const current = mode;
  const hasPct = typeof pct === "number";
  return (
    <Stack direction="row" spacing={0.75} alignItems="center">
      <FormControl size="small" sx={{ minWidth: 190 }}>
        <Select value={current} onChange={(e) => onMode(e.target.value as FeeMode)} renderValue={(v) => (v === "PERCENT" ? `نسبة الإعدادات: ${percentAmountText(order, pct)}` : "أجرة محددة")}>
          <MenuItem value="PERCENT" disabled={!hasPct}>
            {hasPct ? `اعتماد نسبة العمولة (${pct}%)` : "نسبة العمولة غير محددة في الإعدادات"}
          </MenuItem>
          <MenuItem value="FIXED">تحديد أجرة لهذا الطلب</MenuItem>
        </Select>
      </FormControl>
      {current === "FIXED" && (
        <TextField
          size="small"
          type="number"
          label="الأجرة ₪"
          required
          error={feeKey("FIXED", value) === "bad"}
          value={value ?? ""}
          onChange={(e) => onValue(e.target.value)}
          slotProps={{ htmlInput: { min: 0, step: "0.5" } }}
          sx={{ width: 110 }}
        />
      )}
    </Stack>
  );
}

/**
 * One total for a batch, split equally between its orders to the cent (the last order takes the rounding).
 * A blank or non-positive total gives blank amounts, which keeps the assign button off.
 */
function splitTotal(ids: string[], totalRaw: string): Record<string, string> {
  const total = Number(totalRaw.trim());
  const valid = totalRaw.trim() !== "" && Number.isFinite(total) && total > 0 && ids.length > 0;
  const result: Record<string, string> = {};
  const cents = valid ? Math.round(total * 100) : 0;
  const base = ids.length > 0 ? Math.floor(cents / ids.length) : 0;
  ids.forEach((id, index) => {
    if (!valid) result[id] = "";
    else result[id] = String((index === ids.length - 1 ? cents - base * (ids.length - 1) : base) / 100);
  });
  return result;
}

function orderedCouriers<T extends { zone: string }>(list: T[], area: string, strict: boolean): Array<T & { sameArea: boolean }> {
  const tagged = list.map((c) => ({ ...c, sameArea: courierMatchesArea(c.zone, area) }));
  return tagged
    .filter((c) => !strict || c.sameArea)
    .sort((a, b) => Number(b.sameArea) - Number(a.sameArea));
}

export function SortingCenterPanel({
  orders,
  couriers,
  sortingHubs,
  canAssign,
  onChanged,
  commissionPct,
}: SortingCenterPanelProps) {
  const { showToast } = useNotify();
  const hubs = sortingHubs && sortingHubs.length > 0 ? sortingHubs : DEFAULT_HUBS;

  const [selectedHub, setSelectedHub] = useState<string>(hubs[0]?.name ?? "غزة");
  const [selectedForPickup, setSelectedForPickup] = useState<string[]>([]);
  const [pickupCourierId, setPickupCourierId] = useState("");
  // Operations may move a group to another sorting point before handing it to delivery couriers.
  const [hubByGroup, setHubByGroup] = useState<Record<string, string>>({});
  const [deliveryCourierByGroup, setDeliveryCourierByGroup] = useState<Record<string, string>>({});
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string[]>>({});
  const [strictZoneMatch, setStrictZoneMatch] = useState(false);
  // Stores and customers are sorted on separate pages.
  const [kind, setKind] = useState<"B2B" | "B2C">("B2B");
  const [courierByOrder, setCourierByOrder] = useState<Record<string, string>>({});
  // What each courier earns per order, typed by Operations (blank keeps the order's current fee).
  const [feeByOrder, setFeeByOrder] = useState<Record<string, string>>({});
  // One total for all the orders of a batch instead of a fee per order, per scope ("pickup" or a sorting group).
  const [totalOn, setTotalOn] = useState<Record<string, boolean>>({});
  const [totalAmt, setTotalAmt] = useState<Record<string, string>>({});
  const [feeModeByOrder, setFeeModeByOrder] = useState<Record<string, FeeMode>>({});
  const [busy, setBusy] = useState(false);

  /** The commission share exists only once Operations saved it in the settings; until then a fee is typed. */
  const modeOf = (orderId: string): FeeMode =>
    feeModeByOrder[orderId] ?? (typeof commissionPct === "number" ? "PERCENT" : "FIXED");
  /** False while a fixed fee is chosen for the order but not typed. */
  /** The fee choice of an order as a grouping key; an order inside a batch total uses its share of it. */
  const keyOf = (orderId: string): string =>
    orderId in splitById ? feeKey("FIXED", splitById[orderId]) : feeKey(modeOf(orderId), feeByOrder[orderId]);
  const feeOk = (orderId: string) => keyOf(orderId) !== "bad";

  const activeCouriers = couriers.filter((c) => c.isActive !== false);

  const openStandard = orders.filter(
    (o) =>
      o.serviceType !== "EXPRESS" &&
      o.opsStatus === "APPROVED" &&
      !["DELIVERED", "CANCELLED", "DELIVERY_FAILED", "RETURNED_TO_SENDER"].includes(o.status),
  );
  // A delivery courier's decline waits for Operations: the order stays in its sorting group meanwhile.
  const declinedDelivery = (o: BoardOrder) =>
    o.sortingStage === "SORTED_FOR_DELIVERY" && o.courierAccept === "REJECT_PENDING";
  // A standard order Operations already handed to a courier the ordinary way can still be moved into sorting.
  const waitsForSorting = (o: BoardOrder) =>
    !o.sortingStage && ["CREATED", "AWAITING_COURIER_ASSIGNMENT", "COURIER_ASSIGNED"].includes(o.status);
  // Marked as sorted for delivery but with no courier left (an earlier decline was accepted): back in sorting.
  const unassignedSorted = (o: BoardOrder) =>
    o.sortingStage === "SORTED_FOR_DELIVERY" && o.status === "AWAITING_COURIER_ASSIGNMENT";
  const isWaitingOrSorting = (o: BoardOrder) =>
    waitsForSorting(o) ||
    unassignedSorted(o) ||
    o.sortingStage === "PICKUP_FOR_SORTING" ||
    o.sortingStage === "IN_SORTING_CENTER" ||
    declinedDelivery(o);
  const storeCount = openStandard.filter((o) => o.orderType === "B2B" && isWaitingOrSorting(o)).length;
  const customerCount = openStandard.filter((o) => o.orderType !== "B2B" && isWaitingOrSorting(o)).length;
  const isStores = kind === "B2B";
  const b2bStandard = openStandard.filter((o) => (o.orderType === "B2B") === isStores);
  const partyName = (o: BoardOrder) => (isStores ? o.merchantName || "متجر" : o.senderName || "زبون");

  const readyToSort = b2bStandard.filter(waitsForSorting);

  const inSorting = b2bStandard.filter(
    (o) => o.sortingStage === "PICKUP_FOR_SORTING" || o.sortingStage === "IN_SORTING_CENTER" || declinedDelivery(o) || unassignedSorted(o),
  );

  // One section per sorting point: every order there can be picked and given to one courier together.
  const routeGroups = new Map<string, { hub: string; orders: BoardOrder[] }>();
  for (const ord of inSorting) {
    const hub = ord.sortingHub?.trim() || ord.senderAddress?.area?.trim() || "غير محدد";
    const key = hub;
    const existing = routeGroups.get(key);
    if (existing) {
      existing.orders.push(ord);
    } else {
      routeGroups.set(key, { hub, orders: [ord] });
    }
  }

  /** The orders of a section that can be handed out (a declined one waits for Operations). */
  const groupSelection = (key: string, group: { orders: BoardOrder[] }): string[] => {
    const usable = group.orders.filter((o) => o.courierAccept !== "REJECT_PENDING").map((o) => o.orderId);
    return (selectedByGroup[key] ?? usable).filter((id) => usable.includes(id));
  };
  const groupSingleCourier = (ids: string[], defaultCourier: string): boolean =>
    new Set(ids.map((id) => courierByOrder[id] || defaultCourier)).size === 1;
  // Orders whose courier is paid one batch total: their amount is each order's share of it.
  const splitById: Record<string, string> = {};
  if (totalOn.pickup && pickupCourierId && selectedForPickup.length > 1) {
    Object.assign(splitById, splitTotal(selectedForPickup, totalAmt.pickup ?? ""));
  }
  for (const [key, group] of routeGroups) {
    const ids = groupSelection(key, group);
    const fallback = deliveryCourierByGroup[key] ?? "";
    if (totalOn[key] && ids.length > 1 && groupSingleCourier(ids, fallback) && (courierByOrder[ids[0]] || fallback)) {
      Object.assign(splitById, splitTotal(ids, totalAmt[key] ?? ""));
    }
  }
  const totalControl = (scope: string, count: number) => (
    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={totalOn[scope] ? "TOTAL" : "EACH"}
        onChange={(_e, v: string | null) => v && setTotalOn((prev) => ({ ...prev, [scope]: v === "TOTAL" }))}
      >
        <ToggleButton value="EACH">أجرة لكل طلب</ToggleButton>
        <ToggleButton value="TOTAL">إجمالي للكل</ToggleButton>
      </ToggleButtonGroup>
      {totalOn[scope] && (
        <TextField
          size="small"
          type="number"
          label={`إجمالي أجرة ${count} طلبات ₪`}
          required
          value={totalAmt[scope] ?? ""}
          onChange={(e) => setTotalAmt((prev) => ({ ...prev, [scope]: e.target.value }))}
          slotProps={{ htmlInput: { min: 0, step: "0.5" } }}
          sx={{ width: 190 }}
          helperText="يُقسم بالتساوي على الطلبات"
        />
      )}
    </Stack>
  );

  async function assignGroup(assignments: Array<{ courierId: string; ids: string[] }>, hubName: string) {
    setBusy(true);
    try {
      let done = 0;
      // Everything one courier is given in this click is one request for them.
      const batchByCourier = new Map(assignments.map((a) => [a.courierId, crypto.randomUUID()]));
      // One request per courier and fee, so every order keeps the fee typed for it.
      const requests: Array<{ courierId: string; ids: string[]; key: string }> = [];
      for (const a of assignments) {
        const byFee = new Map<string, string[]>();
        for (const id of a.ids) {
          const key = keyOf(id);
          byFee.set(key, [...(byFee.get(key) ?? []), id]);
        }
        for (const [key, ids] of byFee) requests.push({ courierId: a.courierId, ids, key });
      }
      const totalFor = (courierId: string) =>
        requests.filter((r) => r.courierId === courierId).reduce((sum, r) => sum + r.ids.length, 0);
      for (const [index, a] of requests.entries()) {
        const lastForCourier = !requests.slice(index + 1).some((r) => r.courierId === a.courierId);
        const res = await fetch("/api/admin/sorting", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderIds: a.ids,
            stage: "SORTED_FOR_DELIVERY",
            courierId: a.courierId,
            hubName,
            batchId: batchByCourier.get(a.courierId),
            notify: lastForCourier,
            batchCount: totalFor(a.courierId),
            ...(a.key === "pct" ? { useCommission: true } : { driverFee: Number(a.key) }),
          }),
        });
        const data = await res.json();
        if (!data.ok) {
          showToast(data.messageAr ?? "تعذر إسناد الطلبات", "error");
          break;
        }
        done += a.ids.length;
      }
      if (done > 0) showToast(`تم إسناد ${done} طلب لـ${assignments.length} مندوب`, "success");
      setSelectedByGroup({});
      setCourierByOrder({});
      setFeeByOrder({});
      setFeeModeByOrder({});
      setHubByGroup({});
      await onChanged();
    } catch {
      showToast("تعذر الاتصال بالخادم", "error");
    } finally {
      setBusy(false);
    }
  }

  /** Operations' answer to a courier who declined a sorted order; approving sends it back to this section. */
  async function decideDecline(orderId: string, decision: "APPROVED" | "REJECTED") {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/courier-reject-decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const data = await res.json();
      showToast(data.messageAr ?? (data.ok ? "تم تسجيل القرار" : "تعذر تسجيل القرار"), data.ok ? "success" : "error");
      await onChanged();
    } catch {
      showToast("تعذر الاتصال بالخادم", "error");
    } finally {
      setBusy(false);
    }
  }

  async function submitSorting(
    orderIds: string[],
    stage: "PICKUP_FOR_SORTING" | "IN_SORTING_CENTER" | "SORTED_FOR_DELIVERY",
    courierId?: string,
    hubName?: string,
  ) {
    if (orderIds.length === 0) return;
    setBusy(true);
    try {
      // The courier's fee only applies when a courier is named; group the orders that share one.
      const byFee = new Map<string, string[]>();
      for (const id of orderIds) {
        const key = courierId ? keyOf(id) : "";
        byFee.set(key, [...(byFee.get(key) ?? []), id]);
      }
      let message: string | undefined;
      const batchId = courierId ? crypto.randomUUID() : undefined;
      for (const [index, [key, ids]] of [...byFee.entries()].entries()) {
        const res = await fetch("/api/admin/sorting", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderIds: ids,
            stage,
            ...(courierId ? { courierId } : {}),
            ...(batchId ? { batchId, notify: index === byFee.size - 1, batchCount: orderIds.length } : {}),
            ...(hubName ? { hubName } : {}),
            ...(key === "pct" ? { useCommission: true } : key !== "" ? { driverFee: Number(key) } : {}),
          }),
        });
        const data = await res.json();
        if (!data.ok) {
          showToast(data.messageAr ?? "تعذر تحديث مرحلة الفرز", "error");
          await onChanged();
          return;
        }
        message = data.messageAr;
      }
      showToast(message ?? "تم تحديث مرحلة الفرز", "success");
      setFeeByOrder({});
      setFeeModeByOrder({});
      setSelectedForPickup([]);
      setSelectedByGroup({});
      await onChanged();
    } catch {
      showToast("تعذر الاتصال بالخادم", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card sx={{ borderRadius: 2 }}>
      <CardContent sx={{ p: 3 }}>
        <Stack
          direction="row"
          justifyContent="space-between"
          alignItems="center"
          sx={{ mb: 2 }}
          flexWrap="wrap"
          useFlexGap
        >
          <Box>
            <Typography variant="h6" fontWeight={800}>
              الفرز ونقاط الفرز وتوجيه المناديب
            </Typography>
            <Typography variant="caption" color="text.secondary">
              الطلبات العادية (غير المستعجلة) تُنقل إلى نقطة الفرز ثم تُوزع حسب المنطقة على مناديب التوصيل، ويمكن إسناد أكثر من مندوب
              (التوصيل المستعجل يتجاوز الفرز).
            </Typography>
          </Box>
          <Stack direction="row" spacing={1}>
            <Chip size="small" color="info" label={`بانتظار الفرز: ${readyToSort.length}`} />
            <Chip size="small" color="warning" label={`في الفرز: ${inSorting.length}`} />
          </Stack>
        </Stack>

        <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
          <Button
            variant={isStores ? "contained" : "outlined"}
            onClick={() => { setKind("B2B"); setSelectedForPickup([]); setSelectedByGroup({}); }}
          >
            فرز المتاجر ({storeCount})
          </Button>
          <Button
            variant={!isStores ? "contained" : "outlined"}
            onClick={() => { setKind("B2C"); setSelectedForPickup([]); setSelectedByGroup({}); }}
          >
            فرز الزبائن ({customerCount})
          </Button>
        </Stack>

        {typeof commissionPct !== "number" && (
          <Alert severity="warning" sx={{ mb: 2, borderRadius: 2 }}>
            نسبة عمولة السائق غير محددة في الإعدادات (الإعدادات › التعرفة والعمولة). إلى أن تُحدَّد اكتب أجرة المندوب لكل طلب.
          </Alert>
        )}

        {/* Sorting points are managed under Settings; here one is picked for the next assignment. */}
        <Box sx={{ p: 2, borderRadius: 2, bgcolor: "#F8FAFC", border: "1px solid #E2E8F0", mb: 2 }}>
          <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1 }}>
            نقاط الفرز
          </Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {hubs.map((hub) => (
              <Chip
                key={hub.id}
                label={hub.name}
                color={selectedHub === hub.name ? "primary" : "default"}
                variant={selectedHub === hub.name ? "filled" : "outlined"}
                onClick={() => setSelectedHub(hub.name)}
              />
            ))}
          </Stack>
          {hubs.filter((h) => !h.address?.trim()).length > 0 && (
            <Typography variant="caption" color="warning.main" display="block" sx={{ mt: 1 }}>
              بعض النقاط بدون عنوان ({hubs.filter((h) => !h.address?.trim()).map((h) => h.name).join("، ")}). أضفه من الإعدادات › نقاط الفرز ليعرف المندوب أين يذهب.
            </Typography>
          )}
        </Box>

        {/* Couriers by Zone Overview */}
        <Box sx={{ p: 2, borderRadius: 2, bgcolor: "#F8FAFC", border: "1px solid #E2E8F0", mb: 2 }}>
          <Stack
            direction="row"
            justifyContent="space-between"
            alignItems="center"
            sx={{ mb: 1 }}
            flexWrap="wrap"
            useFlexGap
          >
            <Typography variant="subtitle2" fontWeight={800}>
              مناطق المناديب المتاحين ({activeCouriers.length})
            </Typography>
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={strictZoneMatch}
                  onChange={(e) => setStrictZoneMatch(e.target.checked)}
                />
              }
              label={
                <Typography variant="caption" fontWeight={700}>
                  إظهار مناديب نفس المنطقة فقط (افتراضيًا تظهر كل المناديب)
                </Typography>
              }
            />
          </Stack>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {activeCouriers.map((c) => (
              <Chip
                key={c.courierId}
                size="small"
                variant="outlined"
                color={c.isAvailable !== false ? "success" : "warning"}
                label={`${c.name} — ${c.zone}`}
              />
            ))}
            {activeCouriers.length === 0 && (
              <Typography variant="caption" color="text.secondary">
                لا يوجد مناديب مفعّلون حالياً.
              </Typography>
            )}
          </Stack>
        </Box>

        {readyToSort.length > 0 && (
          <Box sx={{ p: 2, borderRadius: 2, bgcolor: "#F8FAFC", border: "1px solid #E2E8F0", mb: 2.5 }}>
            <Stack
              direction="row"
              justifyContent="space-between"
              alignItems="center"
              sx={{ mb: 1.5 }}
              flexWrap="wrap"
              useFlexGap
            >
              <Typography variant="subtitle2" fontWeight={800}>
                1. استلام طلبات {isStores ? "المتاجر" : "الزبائن"} إلى نقطة الفرز ({readyToSort.length})
              </Typography>
              <Button
                size="small"
                onClick={() =>
                  setSelectedForPickup(
                    selectedForPickup.length === readyToSort.length ? [] : readyToSort.map((o) => o.orderId),
                  )
                }
              >
                {selectedForPickup.length === readyToSort.length ? "إلغاء التحديد" : "تحديد الكل"}
              </Button>
            </Stack>

            <Stack spacing={0.75} sx={{ mb: 1.5 }}>
              {readyToSort.map((ord) => {
                const checked = selectedForPickup.includes(ord.orderId);
                return (
                  <Stack
                    key={ord.orderId}
                    direction="row"
                    alignItems="center"
                    spacing={1}
                    sx={{ p: 1, borderRadius: 1.5, bgcolor: "#FFFFFF", border: "1px solid #E2E8F0" }}
                  >
                    <Checkbox
                      size="small"
                      checked={checked}
                      onChange={() =>
                        setSelectedForPickup((prev) =>
                          prev.includes(ord.orderId)
                            ? prev.filter((id) => id !== ord.orderId)
                            : [...prev, ord.orderId],
                        )
                      }
                    />
                    <Typography variant="body2" fontWeight={700}>
                      {ord.trackingNumber}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {partyName(ord)} · {ord.senderAddress?.area || "—"} ←{" "}
                      {ord.recipient?.address?.area || "—"}
                    </Typography>
                    {ord.status === "COURIER_ASSIGNED" && (
                      <Chip
                        size="small"
                        color="warning"
                        variant="outlined"
                        label={`مسند مباشرة لـ${ord.assignedCourierName || "مندوب"}${ord.courierAccept === "ACCEPTED" ? " (قبله)" : ""} — تحويله للفرز يستبدل المندوب`}
                      />
                    )}
                    {canAssign && pickupCourierId && ord.orderId in splitById && (
                      <Chip size="small" color="primary" variant="outlined" label={`حصته: ${splitById[ord.orderId] || "—"} ₪`} sx={{ ml: "auto", fontWeight: 700 }} />
                    )}
                    {canAssign && pickupCourierId && !(ord.orderId in splitById) && (
                      <Box sx={{ ml: "auto" }}>
                        <FeeChoice
                          mode={modeOf(ord.orderId)}
                          value={feeByOrder[ord.orderId]}
                          onMode={(m) => setFeeModeByOrder((prev) => ({ ...prev, [ord.orderId]: m }))}
                          onValue={(v) => setFeeByOrder((prev) => ({ ...prev, [ord.orderId]: v }))}
                          order={ord}
                          pct={commissionPct}
                        />
                      </Box>
                    )}
                  </Stack>
                );
              })}
            </Stack>

            {canAssign && (
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
                <FormControl size="small" sx={{ minWidth: 180 }}>
                  <InputLabel>نقطة الفرز المستلمة</InputLabel>
                  <Select
                    label="نقطة الفرز المستلمة"
                    value={selectedHub}
                    onChange={(e) => setSelectedHub(e.target.value)}
                  >
                    {hubs.map((h) => (
                      <MenuItem key={h.id} value={h.name}>
                        {h.name}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>

                <FormControl size="small" sx={{ minWidth: 220 }}>
                  <InputLabel>مندوب الاستلام للفرز (اختياري)</InputLabel>
                  <Select
                    label="مندوب الاستلام للفرز (اختياري)"
                    value={pickupCourierId}
                    onChange={(e) => setPickupCourierId(e.target.value)}
                  >
                    <MenuItem value="">بدون تحديد مندوب الآن</MenuItem>
                    {orderedCouriers(activeCouriers, selectedHub, strictZoneMatch).map((c) => (
                      <MenuItem key={c.courierId} value={c.courierId}>
                        {c.name} — {c.zone}{c.sameArea ? "" : " (خارج المنطقة)"}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>

                {pickupCourierId && selectedForPickup.length > 1 && totalControl("pickup", selectedForPickup.length)}

                <Button
                  variant="contained"
                  disabled={busy || selectedForPickup.length === 0 || (Boolean(pickupCourierId) && !selectedForPickup.every(feeOk))}
                  onClick={() =>
                    void submitSorting(
                      selectedForPickup,
                      "PICKUP_FOR_SORTING",
                      pickupCourierId || undefined,
                      selectedHub,
                    )
                  }
                >
                  تحويل لنقطة فرز {selectedHub} ({selectedForPickup.length})
                </Button>
              </Stack>
            )}
          </Box>
        )}

        {inSorting.length > 0 && (
          <Stack spacing={2}>
            <Typography variant="subtitle2" fontWeight={800}>
              2. الفرز حسب النقطة والمنطقة وتعيين مناديب التوصيل
            </Typography>
            {Array.from(routeGroups.entries()).map(([groupKey, group]) => {
              const declinedIds = group.orders.filter((o) => o.courierAccept === "REJECT_PENDING").map((o) => o.orderId);
              const usableIds = group.orders.map((o) => o.orderId).filter((id) => !declinedIds.includes(id));
              const awaitingArrivalIds = group.orders
                .filter((o) => o.sortingStage === "PICKUP_FOR_SORTING" && o.courierAccept !== "REJECT_PENDING")
                .map((o) => o.orderId);
              const selectedIds = (selectedByGroup[groupKey] ?? usableIds).filter((id) => !declinedIds.includes(id));
              const chosenCourier = deliveryCourierByGroup[groupKey] ?? "";

              const deliveryHub = hubByGroup[groupKey] ?? group.hub;
              const matchedCouriers = orderedCouriers(activeCouriers, deliveryHub, strictZoneMatch);

              return (
                <Box
                  key={groupKey}
                  sx={{ p: 2, borderRadius: 2, bgcolor: "#F8FAFC", border: "1px solid #E2E8F0" }}
                >
                  <Stack
                    direction="row"
                    justifyContent="space-between"
                    alignItems="center"
                    sx={{ mb: 1.25 }}
                    flexWrap="wrap"
                    useFlexGap
                  >
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Typography variant="subtitle2" fontWeight={800} color="primary">
                        نقطة الفرز: {group.hub}
                      </Typography>
                      <Chip size="small" label={`${group.orders.length} طلب`} color="primary" variant="outlined" />
                      {usableIds.length > 1 && (
                        <Button
                          size="small"
                          onClick={() =>
                            setSelectedByGroup((prev) => ({
                              ...prev,
                              [groupKey]: selectedIds.length === usableIds.length ? [] : usableIds,
                            }))
                          }
                        >
                          {selectedIds.length === usableIds.length ? "إلغاء التحديد" : "تحديد الكل"}
                        </Button>
                      )}
                    </Stack>
                    {canAssign && awaitingArrivalIds.length > 0 && (
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={busy}
                        onClick={() =>
                          void submitSorting(awaitingArrivalIds, "IN_SORTING_CENTER", undefined, group.hub)
                        }
                      >
                        تأكيد وصولها لنقطة الفرز ({awaitingArrivalIds.length})
                      </Button>
                    )}
                  </Stack>

                  <Stack spacing={0.75} sx={{ mb: 1.5 }}>
                    {group.orders.map((ord) => {
                      const isChecked = selectedIds.includes(ord.orderId);
                      const declined = ord.courierAccept === "REJECT_PENDING";
                      if (declined) {
                        return (
                          <Stack
                            key={ord.orderId}
                            direction="row"
                            alignItems="center"
                            spacing={1}
                            flexWrap="wrap"
                            useFlexGap
                            sx={{ p: 1, borderRadius: 1.5, bgcolor: "#FFFBEB", border: "1px solid #FCD34D" }}
                          >
                            <Typography variant="body2" fontWeight={700}>{ord.trackingNumber}</Typography>
                            <Typography variant="caption" color="text.secondary">
                              {partyName(ord)} · {ord.parcelBrief || "طرد"}
                            </Typography>
                            <Chip
                              size="small"
                              color="warning"
                              label={`رفضه المندوب${ord.assignedCourierName ? ` ${ord.assignedCourierName}` : ""}: ${ord.failureReason || "—"}`}
                              sx={{ fontWeight: 700 }}
                            />
                            {canAssign && (
                              <Stack direction="row" spacing={0.75} sx={{ ml: "auto" }}>
                                <Button size="small" variant="contained" disabled={busy} onClick={() => void decideDecline(ord.orderId, "APPROVED")}>
                                  قبول الاعتذار وإعادته للفرز
                                </Button>
                                <Button size="small" color="error" disabled={busy} onClick={() => void decideDecline(ord.orderId, "REJECTED")}>
                                  رفض الاعتذار
                                </Button>
                              </Stack>
                            )}
                          </Stack>
                        );
                      }
                      return (
                        <Stack
                          key={ord.orderId}
                          direction="row"
                          alignItems="center"
                          justifyContent="space-between"
                          sx={{ p: 1, borderRadius: 1.5, bgcolor: "#FFFFFF", border: "1px solid #E2E8F0" }}
                        >
                          <Stack direction="row" alignItems="center" spacing={1}>
                            <Checkbox
                              size="small"
                              checked={isChecked}
                              onChange={() =>
                                setSelectedByGroup((prev) => {
                                  const curr = prev[groupKey] ?? usableIds;
                                  return {
                                    ...prev,
                                    [groupKey]: curr.includes(ord.orderId)
                                      ? curr.filter((id) => id !== ord.orderId)
                                      : [...curr, ord.orderId],
                                  };
                                })
                              }
                            />
                            <Typography variant="body2" fontWeight={700}>
                              {ord.trackingNumber}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {partyName(ord)} · {ord.parcelBrief || "طرد"}
                              {" · "}من {ord.senderAddress?.area || "—"} إلى {ord.recipient?.address?.area || "—"}
                              {ord.recipient?.phone ? ` · هاتف المستلم ${ord.recipient.phone}` : ""}
                            </Typography>
                          </Stack>
                          <Stack direction="row" spacing={1} alignItems="center">
                            {canAssign && ord.orderId in splitById && (
                              <Chip size="small" color="primary" variant="outlined" label={`حصته: ${splitById[ord.orderId] || "—"} ₪`} sx={{ fontWeight: 700 }} />
                            )}
                            {canAssign && !(ord.orderId in splitById) && (
                              <FeeChoice
                                mode={modeOf(ord.orderId)}
                                value={feeByOrder[ord.orderId]}
                                onMode={(m) => setFeeModeByOrder((prev) => ({ ...prev, [ord.orderId]: m }))}
                                onValue={(v) => setFeeByOrder((prev) => ({ ...prev, [ord.orderId]: v }))}
                                order={ord}
                                pct={commissionPct}
                              />
                            )}
                            {canAssign && (
                              <FormControl size="small" sx={{ minWidth: 170 }}>
                                <Select
                                  displayEmpty
                                  value={courierByOrder[ord.orderId] ?? ""}
                                  onChange={(e) => setCourierByOrder((prev) => ({ ...prev, [ord.orderId]: e.target.value }))}
                                  renderValue={(v) =>
                                    v ? (activeCouriers.find((c) => c.courierId === v)?.name ?? "") : "مندوب المجموعة"
                                  }
                                >
                                  <MenuItem value="">مندوب المجموعة</MenuItem>
                                  {matchedCouriers.map((c) => (
                                    <MenuItem key={c.courierId} value={c.courierId}>
                                      {c.name} — {c.zone}{c.sameArea ? "" : " (خارج المنطقة)"}
                                    </MenuItem>
                                  ))}
                                </Select>
                              </FormControl>
                            )}
                            <Chip
                              size="small"
                              color={ord.sortingStage === "IN_SORTING_CENTER" ? "warning" : "info"}
                              label={ord.sortingStage === "IN_SORTING_CENTER" ? "في نقطة الفرز" : "جاري الاستلام للفرز"}
                            />
                          </Stack>
                        </Stack>
                      );
                    })}
                  </Stack>

                  {canAssign && (
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems="center">
                      <FormControl size="small" sx={{ minWidth: 240 }}>
                        <InputLabel>مندوب المجموعة الافتراضي</InputLabel>
                        <Select
                          label="مندوب المجموعة الافتراضي"
                          value={chosenCourier}
                          onChange={(e) =>
                            setDeliveryCourierByGroup((prev) => ({ ...prev, [groupKey]: e.target.value }))
                          }
                        >
                          {matchedCouriers.map((c) => (
                            <MenuItem key={c.courierId} value={c.courierId}>
                              {c.name} — {c.zone}{c.sameArea ? "" : " (خارج المنطقة)"}
                            </MenuItem>
                          ))}
                          {matchedCouriers.length === 0 && (
                            <MenuItem disabled value="">
                              لا يوجد مندوب متاح
                            </MenuItem>
                          )}
                        </Select>
                      </FormControl>
                      <FormControl size="small" sx={{ minWidth: 170 }}>
                        <InputLabel>نقطة الفرز للتسليم</InputLabel>
                        <Select
                          label="نقطة الفرز للتسليم"
                          value={deliveryHub}
                          onChange={(e) => setHubByGroup((prev) => ({ ...prev, [groupKey]: e.target.value }))}
                        >
                          {!hubs.some((h) => h.name === group.hub) && <MenuItem value={group.hub}>{group.hub}</MenuItem>}
                          {hubs.map((h) => (
                            <MenuItem key={h.id} value={h.name}>
                              {h.name}
                            </MenuItem>
                          ))}
                        </Select>
                      </FormControl>
                      {selectedIds.length > 1 && groupSingleCourier(selectedIds, chosenCourier) && (courierByOrder[selectedIds[0]] || chosenCourier) !== "" &&
                        totalControl(groupKey, selectedIds.length)}
                      <Button
                        variant="contained"
                        color="primary"
                        disabled={busy || selectedIds.length === 0 || selectedIds.some((id) => !(courierByOrder[id] || chosenCourier) || !feeOk(id))}
                        onClick={() => {
                          const byCourier = new Map<string, string[]>();
                          for (const id of selectedIds) {
                            const courier = courierByOrder[id] || chosenCourier;
                            byCourier.set(courier, [...(byCourier.get(courier) ?? []), id]);
                          }
                          void assignGroup(
                            Array.from(byCourier, ([courierId, ids]) => ({ courierId, ids })),
                            deliveryHub,
                          );
                        }}
                      >
                        إسناد للتوصيل من الفرز ({selectedIds.length})
                      </Button>
                    </Stack>
                  )}
                </Box>
              );
            })}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
