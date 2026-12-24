import { useState } from "react";
import {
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
  Typography,
} from "@mui/material";
import type { BoardCourier, BoardOrder } from "./OrderBoard.tsx";
import { useNotify } from "./NotificationProvider.tsx";

export interface SortingHubItem {
  id: string;
  name: string;
  governorate: string;
  isActive: boolean;
}

interface SortingCenterPanelProps {
  orders: BoardOrder[];
  couriers: BoardCourier[];
  sortingHubs?: SortingHubItem[];
  canAssign: boolean;
  onChanged: () => Promise<void> | void;
  /** The driver commission saved in the pricing settings; shown as the fee used when none is typed. */
  commissionPct?: number | null;
}

const GOV_OPTIONS = [
  { value: "GAZA", label: "غزة" },
  { value: "NORTH_GAZA", label: "شمال غزة" },
  { value: "MIDDLE_AREA", label: "الوسطى" },
  { value: "KHAN_YUNIS", label: "خانيونس" },
  { value: "RAFAH", label: "رفح" },
] as const;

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
/** A typed fee as a stable grouping key; blank or invalid means "keep the current fee". */
function feeKey(raw: string | undefined): string {
  const text = (raw ?? "").trim();
  if (text === "") return "";
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? String(n) : "";
}

/** The courier's fee if the field is left blank: the saved commission share of the order's fee. */
function defaultFeePlaceholder(order: { quote?: { feeAmount: number } | null }, pct?: number | null): string {
  const fee = order.quote?.feeAmount ?? 0;
  if (typeof pct !== "number" || !(fee > 0)) return "حسب نسبة العمولة";
  return `${Math.round(fee * pct) / 100} (نسبة ${pct}%)`;
}

const HUB_ADDRESS_KEY = "batka.sortingAddressByHub";

function readHubAddresses(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(HUB_ADDRESS_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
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

  const [newHubName, setNewHubName] = useState("");
  const [newHubGov, setNewHubGov] = useState("GAZA");
  const [selectedHub, setSelectedHub] = useState<string>(hubs[0]?.name ?? "غزة");
  const [selectedForPickup, setSelectedForPickup] = useState<string[]>([]);
  const [pickupCourierId, setPickupCourierId] = useState("");
  const [deliveryCourierByGroup, setDeliveryCourierByGroup] = useState<Record<string, string>>({});
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string[]>>({});
  const [strictZoneMatch, setStrictZoneMatch] = useState(false);
  // Stores and customers are sorted on separate pages.
  const [kind, setKind] = useState<"B2B" | "B2C">("B2B");
  const [courierByOrder, setCourierByOrder] = useState<Record<string, string>>({});
  // What each courier earns per order, typed by Operations (blank keeps the order's current fee).
  // The address of each sorting point as Operations typed it; the courier sees it with the order.
  const [addressByHub, setAddressByHub] = useState<Record<string, string>>(readHubAddresses);
  const [feeByOrder, setFeeByOrder] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const activeCouriers = couriers.filter((c) => c.isActive !== false);

  const openStandard = orders.filter(
    (o) =>
      o.serviceType !== "EXPRESS" &&
      o.opsStatus === "APPROVED" &&
      !["DELIVERED", "CANCELLED", "DELIVERY_FAILED", "RETURNED_TO_SENDER"].includes(o.status),
  );
  const isWaitingOrSorting = (o: BoardOrder) =>
    (!o.sortingStage && ["CREATED", "AWAITING_COURIER_ASSIGNMENT"].includes(o.status)) ||
    o.sortingStage === "PICKUP_FOR_SORTING" ||
    o.sortingStage === "IN_SORTING_CENTER";
  const storeCount = openStandard.filter((o) => o.orderType === "B2B" && isWaitingOrSorting(o)).length;
  const customerCount = openStandard.filter((o) => o.orderType !== "B2B" && isWaitingOrSorting(o)).length;
  const isStores = kind === "B2B";
  const b2bStandard = openStandard.filter((o) => (o.orderType === "B2B") === isStores);
  const partyName = (o: BoardOrder) => (isStores ? o.merchantName || "متجر" : o.senderName || "زبون");

  const readyToSort = b2bStandard.filter(
    (o) => !o.sortingStage && ["CREATED", "AWAITING_COURIER_ASSIGNMENT"].includes(o.status),
  );

  const inSorting = b2bStandard.filter(
    (o) => o.sortingStage === "PICKUP_FOR_SORTING" || o.sortingStage === "IN_SORTING_CENTER",
  );

  // Group in-sorting orders by (sortingHub / pickupArea -> deliveryArea)
  const routeGroups = new Map<string, { hub: string; toArea: string; orders: BoardOrder[] }>();
  for (const ord of inSorting) {
    const hub = ord.sortingHub?.trim() || ord.senderAddress?.area?.trim() || "غير محدد";
    const toArea = ord.recipient?.address?.area?.trim() || "غير محدد";
    const key = `${hub}__${toArea}`;
    const existing = routeGroups.get(key);
    if (existing) {
      existing.orders.push(ord);
    } else {
      routeGroups.set(key, { hub, toArea, orders: [ord] });
    }
  }

  async function handleAddHub() {
    const name = newHubName.trim();
    if (!name) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/sorting-hubs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, governorate: newHubGov }),
      });
      const data = await res.json();
      if (!data.ok) {
        showToast(data.messageAr ?? "تعذر إضافة نقطة الفرز", "error");
        return;
      }
      setNewHubName("");
      setSelectedHub(data.hub?.name ?? name);
      showToast(`تمت إضافة نقطة الفرز: ${name}`, "success");
      await onChanged();
    } catch {
      showToast("تعذر الاتصال بالخادم", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteHub(hubId: string, name: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/sorting-hubs/${encodeURIComponent(hubId)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (data.ok) {
        showToast(`تم حذف نقطة الفرز: ${name}`, "info");
        await onChanged();
      }
    } catch {
      showToast("تعذر الاتصال بالخادم", "error");
    } finally {
      setBusy(false);
    }
  }

  /** Hands the selected orders of a group to delivery couriers, one request per courier. */
  function setHubAddress(hub: string, value: string) {
    setAddressByHub((prev) => {
      const next = { ...prev, [hub]: value };
      try {
        localStorage.setItem(HUB_ADDRESS_KEY, JSON.stringify(next));
      } catch {
        // Storage can be full or blocked; the field still works for this session.
      }
      return next;
    });
  }

  async function assignGroup(assignments: Array<{ courierId: string; ids: string[] }>, hubName: string) {
    setBusy(true);
    try {
      let done = 0;
      // One request per courier and fee, so every order keeps the fee typed for it.
      const requests: Array<{ courierId: string; ids: string[]; fee?: number }> = [];
      for (const a of assignments) {
        const byFee = new Map<string, string[]>();
        for (const id of a.ids) byFee.set(feeKey(feeByOrder[id]), [...(byFee.get(feeKey(feeByOrder[id])) ?? []), id]);
        for (const [key, ids] of byFee) requests.push({ courierId: a.courierId, ids, ...(key === "" ? {} : { fee: Number(key) }) });
      }
      for (const a of requests) {
        const res = await fetch("/api/admin/sorting", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderIds: a.ids,
            stage: "SORTED_FOR_DELIVERY",
            courierId: a.courierId,
            hubName,
            ...(addressByHub[hubName]?.trim() ? { sortingAddress: addressByHub[hubName].trim() } : {}),
            ...(a.fee !== undefined ? { driverFee: a.fee } : {}),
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
        const key = courierId ? feeKey(feeByOrder[id]) : "";
        byFee.set(key, [...(byFee.get(key) ?? []), id]);
      }
      let message: string | undefined;
      for (const [key, ids] of byFee) {
        const res = await fetch("/api/admin/sorting", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderIds: ids,
            stage,
            ...(courierId ? { courierId } : {}),
            ...(hubName ? { hubName } : {}),
            ...(hubName && addressByHub[hubName]?.trim() ? { sortingAddress: addressByHub[hubName].trim() } : {}),
            ...(key !== "" ? { driverFee: Number(key) } : {}),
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

        {/* Sorting Hubs Management */}
        <Box sx={{ p: 2, borderRadius: 2, bgcolor: "#F8FAFC", border: "1px solid #E2E8F0", mb: 2 }}>
          <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1 }}>
            نقاط الفرز المعتمدة
          </Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: canAssign ? 1.5 : 0 }}>
            {hubs.map((hub) => (
              <Chip
                key={hub.id}
                label={hub.name}
                color={selectedHub === hub.name ? "primary" : "default"}
                variant={selectedHub === hub.name ? "filled" : "outlined"}
                onClick={() => setSelectedHub(hub.name)}
                onDelete={
                  canAssign && hubs.length > 1
                    ? () => void handleDeleteHub(hub.id, hub.name)
                    : undefined
                }
              />
            ))}
          </Stack>

          {canAssign && (
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems="center">
              <TextField
                size="small"
                label="إضافة نقطة فرز جديدة"
                placeholder="مثال: شمال غزة، رفح..."
                value={newHubName}
                onChange={(e) => setNewHubName(e.target.value)}
                sx={{ minWidth: 200 }}
              />
              <FormControl size="small" sx={{ minWidth: 140 }}>
                <InputLabel>المحافظة</InputLabel>
                <Select
                  label="المحافظة"
                  value={newHubGov}
                  onChange={(e) => setNewHubGov(e.target.value)}
                >
                  {GOV_OPTIONS.map((g) => (
                    <MenuItem key={g.value} value={g.value}>
                      {g.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <Button
                variant="outlined"
                disabled={busy || !newHubName.trim()}
                onClick={() => void handleAddHub()}
              >
                إضافة نقطة فرز
              </Button>
            </Stack>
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
                    {canAssign && pickupCourierId && (
                      <TextField
                        size="small"
                        type="number"
                        label="أجرة المندوب ₪"
                        placeholder={defaultFeePlaceholder(ord, commissionPct)}
                        value={feeByOrder[ord.orderId] ?? ""}
                        onChange={(e) => setFeeByOrder((prev) => ({ ...prev, [ord.orderId]: e.target.value }))}
                        slotProps={{ htmlInput: { min: 0, step: "0.5" }, inputLabel: { shrink: true } }}
                        sx={{ width: 130, ml: "auto" }}
                      />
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

                {pickupCourierId && (
                  <TextField
                    size="small"
                    label={`عنوان نقطة الفرز ${selectedHub}`}
                    value={addressByHub[selectedHub] ?? ""}
                    onChange={(e) => setHubAddress(selectedHub, e.target.value)}
                    slotProps={{ htmlInput: { maxLength: 300 } }}
                    sx={{ minWidth: 260 }}
                  />
                )}

                <Button
                  variant="contained"
                  disabled={busy || selectedForPickup.length === 0}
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
              const awaitingArrivalIds = group.orders
                .filter((o) => o.sortingStage === "PICKUP_FOR_SORTING")
                .map((o) => o.orderId);
              const selectedIds = selectedByGroup[groupKey] ?? group.orders.map((o) => o.orderId);
              const chosenCourier = deliveryCourierByGroup[groupKey] ?? "";

              const matchedCouriers = orderedCouriers(activeCouriers, group.hub, strictZoneMatch);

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
                        نقطة الفرز: {group.hub} ← منطقة التسليم: {group.toArea}
                      </Typography>
                      <Chip size="small" label={`${group.orders.length} طلب`} color="primary" variant="outlined" />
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
                                  const curr = prev[groupKey] ?? group.orders.map((o) => o.orderId);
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
                            {canAssign && (
                              <TextField
                                size="small"
                                type="number"
                                label="أجرة المندوب ₪"
                        placeholder={defaultFeePlaceholder(ord, commissionPct)}
                                value={feeByOrder[ord.orderId] ?? ""}
                                onChange={(e) => setFeeByOrder((prev) => ({ ...prev, [ord.orderId]: e.target.value }))}
                                slotProps={{ htmlInput: { min: 0, step: "0.5" }, inputLabel: { shrink: true } }}
                                sx={{ width: 130 }}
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
                      <TextField
                        size="small"
                        label={`عنوان نقطة الفرز ${group.hub}`}
                        value={addressByHub[group.hub] ?? ""}
                        onChange={(e) => setHubAddress(group.hub, e.target.value)}
                        slotProps={{ htmlInput: { maxLength: 300 } }}
                        sx={{ minWidth: 260 }}
                      />
                      <Button
                        variant="contained"
                        color="primary"
                        disabled={busy || selectedIds.length === 0 || selectedIds.some((id) => !(courierByOrder[id] || chosenCourier))}
                        onClick={() => {
                          const byCourier = new Map<string, string[]>();
                          for (const id of selectedIds) {
                            const courier = courierByOrder[id] || chosenCourier;
                            byCourier.set(courier, [...(byCourier.get(courier) ?? []), id]);
                          }
                          void assignGroup(
                            Array.from(byCourier, ([courierId, ids]) => ({ courierId, ids })),
                            group.hub,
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
