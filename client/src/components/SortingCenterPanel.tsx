import { useState } from "react";
import {
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import type { BoardCourier, BoardOrder } from "./OrderBoard.tsx";
import { useNotify } from "./NotificationProvider.tsx";

interface SortingCenterPanelProps {
  orders: BoardOrder[];
  couriers: BoardCourier[];
  canAssign: boolean;
  onChanged: () => Promise<void> | void;
}

export function SortingCenterPanel({
  orders,
  couriers,
  canAssign,
  onChanged,
}: SortingCenterPanelProps) {
  const { showToast } = useNotify();
  const [selectedForPickup, setSelectedForPickup] = useState<string[]>([]);
  const [pickupCourierId, setPickupCourierId] = useState("");
  const [deliveryCourierByArea, setDeliveryCourierByArea] = useState<Record<string, string>>({});
  const [selectedByArea, setSelectedByArea] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);

  const activeCouriers = couriers.filter((c) => c.isActive !== false);

  const b2bStandard = orders.filter(
    (o) =>
      o.orderType === "B2B" &&
      o.serviceType !== "EXPRESS" &&
      o.opsStatus === "APPROVED" &&
      !["DELIVERED", "CANCELLED", "DELIVERY_FAILED", "RETURNED_TO_SENDER"].includes(o.status),
  );

  const readyToSort = b2bStandard.filter(
    (o) => !o.sortingStage && ["CREATED", "AWAITING_COURIER_ASSIGNMENT"].includes(o.status),
  );

  const inSorting = b2bStandard.filter(
    (o) => o.sortingStage === "PICKUP_FOR_SORTING" || o.sortingStage === "IN_SORTING_CENTER",
  );

  if (readyToSort.length === 0 && inSorting.length === 0) {
    return null;
  }

  const areaGroups = new Map<string, BoardOrder[]>();
  for (const ord of inSorting) {
    const area = ord.recipient?.address?.area?.trim() || "غير محدد";
    const list = areaGroups.get(area) ?? [];
    list.push(ord);
    areaGroups.set(area, list);
  }

  async function submitSorting(
    orderIds: string[],
    stage: "PICKUP_FOR_SORTING" | "IN_SORTING_CENTER" | "SORTED_FOR_DELIVERY",
    courierId?: string,
  ) {
    if (orderIds.length === 0) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/sorting", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderIds,
          stage,
          ...(courierId ? { courierId } : {}),
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        showToast(data.messageAr ?? "تعذر تحديث مرحلة الفرز", "error");
        return;
      }
      showToast(data.messageAr ?? "تم تحديث مرحلة الفرز", "success");
      setSelectedForPickup([]);
      setSelectedByArea({});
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
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Box>
            <Typography variant="h6" fontWeight={800}>
              مركز الفرز وتوزيع طلبات المتاجر حسب المنطقة
            </Typography>
            <Typography variant="caption" color="text.secondary">
              الطلبات العادية من المتاجر تمر بمرحلة الفرز ثم تُوزع حسب منطقة التسليم على سائق أو أكثر (التوصيل السريع يتجاوز الفرز).
            </Typography>
          </Box>
          <Stack direction="row" spacing={1}>
            <Chip size="small" color="info" label={`بانتظار النقل للفرز: ${readyToSort.length}`} />
            <Chip size="small" color="warning" label={`في الفرز: ${inSorting.length}`} />
          </Stack>
        </Stack>

        {readyToSort.length > 0 && (
          <Box sx={{ p: 2, borderRadius: 2, bgcolor: "#F8FAFC", border: "1px solid #E2E8F0", mb: 2.5 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }} flexWrap="wrap" useFlexGap>
              <Typography variant="subtitle2" fontWeight={800}>
                1. استلام طلبات المتاجر إلى مركز الفرز ({readyToSort.length})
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
                      {ord.merchantName || "متجر"} · {ord.senderAddress?.area || "—"} ←{" "}
                      {ord.recipient?.address?.area || "—"}
                    </Typography>
                  </Stack>
                );
              })}
            </Stack>

            {canAssign && (
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems="center">
                <FormControl size="small" sx={{ minWidth: 220 }}>
                  <InputLabel>مندوب الاستلام للفرز (اختياري)</InputLabel>
                  <Select
                    label="مندوب الاستلام للفرز (اختياري)"
                    value={pickupCourierId}
                    onChange={(e) => setPickupCourierId(e.target.value)}
                  >
                    <MenuItem value="">بدون تحديد مندوب الآن</MenuItem>
                    {activeCouriers.map((c) => (
                      <MenuItem key={c.courierId} value={c.courierId}>
                        {c.name} ({c.zone})
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <Button
                  variant="contained"
                  disabled={busy || selectedForPickup.length === 0}
                  onClick={() =>
                    void submitSorting(selectedForPickup, "PICKUP_FOR_SORTING", pickupCourierId || undefined)
                  }
                >
                  تحويل لمرحلة الفرز ({selectedForPickup.length})
                </Button>
              </Stack>
            )}
          </Box>
        )}

        {inSorting.length > 0 && (
          <Stack spacing={2}>
            <Typography variant="subtitle2" fontWeight={800}>
              2. الفرز حسب المنطقة وتعيين مناديب التوصيل النهائي
            </Typography>
            {Array.from(areaGroups.entries()).map(([area, groupOrders]) => {
              const awaitingArrivalIds = groupOrders
                .filter((o) => o.sortingStage === "PICKUP_FOR_SORTING")
                .map((o) => o.orderId);
              const selectedIds = selectedByArea[area] ?? groupOrders.map((o) => o.orderId);
              const chosenCourier = deliveryCourierByArea[area] ?? "";

              return (
                <Box
                  key={area}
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
                        منطقة التسليم: {area}
                      </Typography>
                      <Chip size="small" label={`${groupOrders.length} طلب`} color="primary" variant="outlined" />
                    </Stack>
                    {canAssign && awaitingArrivalIds.length > 0 && (
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={busy}
                        onClick={() => void submitSorting(awaitingArrivalIds, "IN_SORTING_CENTER")}
                      >
                        تأكيد وصولها لمركز الفرز ({awaitingArrivalIds.length})
                      </Button>
                    )}
                  </Stack>

                  <Stack spacing={0.75} sx={{ mb: 1.5 }}>
                    {groupOrders.map((ord) => {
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
                                setSelectedByArea((prev) => {
                                  const curr = prev[area] ?? groupOrders.map((o) => o.orderId);
                                  return {
                                    ...prev,
                                    [area]: curr.includes(ord.orderId)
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
                              {ord.merchantName || "متجر"} · {ord.parcelBrief || "طرد"}
                            </Typography>
                          </Stack>
                          <Chip
                            size="small"
                            color={ord.sortingStage === "IN_SORTING_CENTER" ? "warning" : "info"}
                            label={ord.sortingStage === "IN_SORTING_CENTER" ? "في مركز الفرز" : "جاري الاستلام للفرز"}
                          />
                        </Stack>
                      );
                    })}
                  </Stack>

                  {canAssign && (
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems="center">
                      <FormControl size="small" sx={{ minWidth: 220 }}>
                        <InputLabel>مندوب التوصيل لمنطقة {area}</InputLabel>
                        <Select
                          label={`مندوب التوصيل لمنطقة ${area}`}
                          value={chosenCourier}
                          onChange={(e) =>
                            setDeliveryCourierByArea((prev) => ({ ...prev, [area]: e.target.value }))
                          }
                        >
                          {activeCouriers.map((c) => (
                            <MenuItem key={c.courierId} value={c.courierId}>
                              {c.name} ({c.zone})
                            </MenuItem>
                          ))}
                        </Select>
                      </FormControl>
                      <Button
                        variant="contained"
                        color="primary"
                        disabled={busy || !chosenCourier || selectedIds.length === 0}
                        onClick={() =>
                          void submitSorting(selectedIds, "SORTED_FOR_DELIVERY", chosenCourier)
                        }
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
