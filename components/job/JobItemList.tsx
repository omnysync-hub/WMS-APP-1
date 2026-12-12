import { Text, View } from "react-native";
import { Package, Wrench } from "lucide-react-native";
import { EmptyState } from "@/components/ui/EmptyState";
import { PressableScale } from "@/components/ui/PressableScale";
import { TextField } from "@/components/ui/TextField";
import { Minus, Plus, Percent, X } from "lucide-react-native";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { colors, radius, space, tapMin, icon, layout, type } from "@/constants/theme";
import { formatMoney, parseJobLine, toPkrLabel } from "@/lib/jobLineFormat";
import { haptic } from "@/lib/haptics";
import type { JobItem } from "@/types";

function LineCard({
  item,
  editable,
  onChangeActual,
  onChangeRate,
  onRemove,
  onDiscountPress,
}: {
  item: JobItem;
  editable?: boolean;
  onChangeActual?: (id: string, qty: number) => void;
  onChangeRate?: (id: string, rate: number) => void;
  onRemove?: (id: string) => void;
  onDiscountPress?: (item: JobItem) => void;
}) {
  const line = parseJobLine(item);
  const currentActual = line.qtyActual != null ? Number(line.qtyActual) : 0;
  const isLeftover = !line.isService && line.qtyPlanned > currentActual;

  const handleStep = (delta: number) => {
    void haptic.select();
    const max = line.qtyPlanned > 0 ? line.qtyPlanned : 999;
    const next = Math.min(max, Math.max(0, currentActual + delta));
    onChangeActual?.(item.id, next);
  };

  return (
    <View
      style={{
        backgroundColor: colors.surfaceElevated,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        padding: layout.rowPadding,
        gap: space.sm,
      }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: space.sm, flexWrap: "wrap" }}>
        <View style={{ flex: 1, minWidth: 150 }}>
          <Text style={{ color: colors.text, fontWeight: "800", fontSize: 15, lineHeight: 21 }}>
            {line.title}
          </Text>
          {line.subtitle ? (
            <Text style={{ color: colors.textDim, fontSize: 13, marginTop: 2 }}>
              Added by {line.subtitle}
            </Text>
          ) : null}
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {!line.isService && onDiscountPress ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`Get discount on ${line.title}`}
              onPress={() => {
                void haptic.press();
                onDiscountPress(item);
              }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                backgroundColor: "rgba(251, 191, 36, 0.15)",
                borderWidth: 1.5,
                borderColor: colors.warning,
                minHeight: tapMin,
                paddingHorizontal: space.md,
                paddingVertical: space.sm,
                borderRadius: radius.sm,
              }}
            >
              <Percent size={icon.inline} strokeWidth={icon.stroke} color={colors.warning} />
              <Text style={{ color: colors.warning, fontWeight: "800", fontSize: 14 }}>
                Get discount
              </Text>
            </PressableScale>
          ) : null}


        </View>
      </View>

      {line.tags.length > 0 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {line.tags.map((t) => (
            <StatusBadge
              key={t}
              label={t}
              tone={
                t.includes("approved")
                  ? "Approved"
                  : t.includes("pending")
                    ? "Pending"
                    : t === "Issued"
                      ? "Approved"
                      : t === "Equipment"
                        ? "InProgress"
                        : "normal"
              }
            />
          ))}
        </View>
      ) : null}

      {/* Pricing and Quantity breakdown */}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          rowGap: space.md,
          backgroundColor: colors.surface,
          borderRadius: radius.md,
          paddingVertical: space.md,
          paddingHorizontal: space.sm,
          borderWidth: 1,
          borderColor: colors.border,
          alignItems: "center",
        }}
      >
        <View style={{ flexGrow: 1, flexBasis: "42%", minWidth: 96, alignItems: "center", paddingHorizontal: space.xs }}>
          <Text style={{ color: colors.textDim, fontSize: 12.5, lineHeight: 17, fontWeight: "700", letterSpacing: 0.5 }}>UNIT PRICE</Text>
          <Text style={{ color: colors.text, fontWeight: "800", fontSize: 14, lineHeight: 20, marginTop: 2, textAlign: "center", fontVariant: ["tabular-nums"] }}>
            {line.unitRate != null ? formatMoney(line.unitRate) : "—"}
          </Text>
        </View>

        <View style={{ width: 1, height: 26, backgroundColor: colors.divider, display: "none" }} />

        <View style={{ flexGrow: 1, flexBasis: "42%", minWidth: 96, alignItems: "center", paddingHorizontal: space.xs }}>
          <Text style={{ color: colors.textDim, fontSize: 12.5, lineHeight: 17, fontWeight: "700", letterSpacing: 0.5 }}>
            {line.isService ? "QTY" : "PLANNED"}
          </Text>
          <Text style={{ color: colors.text, fontWeight: "800", fontSize: 14, lineHeight: 20, marginTop: 2, textAlign: "center", fontVariant: ["tabular-nums"] }}>
            {line.isService ? (line.qtyActual ?? line.qtyPlanned ?? 1) : line.qtyPlanned}
            {line.unit ? ` ${line.unit}` : ""}
          </Text>
        </View>

        {!line.isService && (
          <>
            <View style={{ width: 1, height: 26, backgroundColor: colors.divider, display: "none" }} />
            <View style={{ flexGrow: 1, flexBasis: "42%", minWidth: 96, alignItems: "center", paddingHorizontal: space.xs }}>
              <Text style={{ color: colors.textDim, fontSize: 12.5, lineHeight: 17, fontWeight: "700", letterSpacing: 0.5 }}>USED</Text>
              <Text
                style={{
                  color: currentActual > 0 ? colors.text : colors.textDim,
                  fontWeight: "800",
                  fontSize: 14,
                  marginTop: 2,
                }}
              >
                {currentActual}
                {line.unit ? ` ${line.unit}` : ""}
              </Text>
            </View>
          </>
        )}

        <View style={{ width: 1, height: 26, backgroundColor: colors.divider, display: "none" }} />

        <View style={{ flexGrow: 1, flexBasis: "42%", minWidth: 96, alignItems: "center", paddingHorizontal: space.xs }}>
          <Text style={{ color: colors.textDim, fontSize: 12.5, lineHeight: 17, fontWeight: "700", letterSpacing: 0.5 }}>LINE TOTAL</Text>
          <Text style={{ color: colors.text, fontWeight: "800", fontSize: 14, lineHeight: 20, marginTop: 2, textAlign: "center", fontVariant: ["tabular-nums"] }}>
            {formatMoney(line.lineTotal)}
          </Text>
        </View>
      </View>

      {/* Service editing: Rate & Quantity */}
      {line.isService && !line.isEquipment && editable && (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            paddingTop: space.xs,
            gap: space.md,
          }}
        >
          {/* Service Rate Edit */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={{ color: colors.textDim, fontSize: 13, fontWeight: "700" }}>Rate:</Text>
            <TextField
              keyboardType="decimal-pad"
              value={String(line.unitRate ?? 0)}
              onChangeText={(t) => {
                const raw = Number(t.replace(/[^0-9.]/g, "")) || 0;
                onChangeRate?.(item.id, raw);
              }}
              style={{
                width: 88,
                minHeight: tapMin,
                backgroundColor: colors.surface,
                color: colors.text,
                borderRadius: radius.sm,
                textAlign: "center",
                fontWeight: "800",
                fontSize: 14,
                borderWidth: 1,
                borderColor: colors.border,
                paddingVertical: 0,
              }}
            />
          </View>

          {/* Service Quantity controls */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={{ color: colors.textDim, fontSize: 13, fontWeight: "700" }}>Qty:</Text>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Decrease service quantity"
              onPress={() => {
                void haptic.select();
                const cur = Number(line.qtyActual ?? line.qtyPlanned ?? 1);
                const next = Math.max(1, cur - 1);
                onChangeActual?.(item.id, next);
              }}
              style={{
                width: tapMin,
                height: tapMin,
                borderRadius: radius.sm,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.border,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Minus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />
            </PressableScale>

            <TextField
              keyboardType="decimal-pad"
              value={String(line.qtyActual ?? line.qtyPlanned ?? 1)}
              onChangeText={(t) => {
                // No silent floor: an emptied/zero quantity stays visible as
                // entered and is blocked by the save/complete validation
                // (quantity is required and must be > 0), instead of being
                // quietly rewritten to 1.
                const raw = Number(t.replace(/[^0-9.]/g, "")) || 0;
                onChangeActual?.(item.id, raw);
              }}
              style={{
                width: 56,
                minHeight: tapMin,
                backgroundColor: colors.surface,
                color: colors.text,
                borderRadius: radius.sm,
                textAlign: "center",
                fontWeight: "800",
                fontSize: 14,
                borderWidth: 1,
                borderColor: colors.border,
                paddingVertical: 0,
              }}
            />

            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Increase service quantity"
              onPress={() => {
                void haptic.select();
                const cur = Number(line.qtyActual ?? line.qtyPlanned ?? 1);
                onChangeActual?.(item.id, cur + 1);
              }}
              style={{
                width: tapMin,
                height: tapMin,
                borderRadius: radius.sm,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.border,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Plus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />
            </PressableScale>
          </View>
        </View>
      )}

      {/* Materials Used Quantity controls */}
      {!line.isService && (
        <View style={{ gap: 8, paddingTop: 4 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: space.md,
            }}
          >
            <View style={{ flex: 1, minWidth: 150 }}>
              <Text style={{ color: colors.text, fontWeight: "700", fontSize: 14 }}>Used Quantity</Text>
              <Text style={{ color: colors.textDim, fontSize: 12.5, lineHeight: 17, marginTop: 1 }}>
                {currentActual === 0
                  ? "None used yet · not billed"
                  : isLeftover
                    ? `${currentActual}${line.unit ? ` ${line.unit}` : ""} used · ${line.qtyPlanned - currentActual}${line.unit ? ` ${line.unit}` : ""} leftover to return`
                    : `All ${currentActual}${line.unit ? ` ${line.unit}` : ""} used`}
              </Text>
            </View>

            {editable ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Decrease used quantity"
                  onPress={() => handleStep(-1)}
                  style={{
                    width: tapMin,
                    height: tapMin,
                    borderRadius: radius.sm,
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.border,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Minus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />
                </PressableScale>

                <TextField
                  keyboardType="decimal-pad"
                  value={String(currentActual)}
                  onChangeText={(t) => {
                    const raw = Number(t.replace(/[^0-9.]/g, "")) || 0;
                    const max = line.qtyPlanned > 0 ? line.qtyPlanned : 999;
                    onChangeActual?.(item.id, Math.min(max, raw));
                  }}
                  style={{
                    width: 56,
                    minHeight: tapMin,
                    backgroundColor: colors.surface,
                    color: colors.text,
                    borderRadius: radius.sm,
                    textAlign: "center",
                    fontWeight: "800",
                    fontSize: 14,
                    borderWidth: 1,
                    borderColor: colors.border,
                    paddingVertical: 0,
                  }}
                />

                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Increase used quantity"
                  onPress={() => handleStep(1)}
                  style={{
                    width: tapMin,
                    height: tapMin,
                    borderRadius: radius.sm,
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.border,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Plus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />
                </PressableScale>
              </View>
            ) : (
              <View
                style={{
                  backgroundColor: colors.surface,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: radius.sm,
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <Text style={{ color: colors.text, fontWeight: "800", fontSize: 14 }}>
                  {currentActual}{line.unit ? ` ${line.unit}` : ""} used
                </Text>
              </View>
            )}
          </View>

          {editable && line.qtyPlanned > 0 && (
            <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Set used quantity to 0"
                onPress={() => {
                  void haptic.select();
                  onChangeActual?.(item.id, 0);
                }}
                style={{
                  minHeight: tapMin,
                  justifyContent: "center",
                  paddingHorizontal: space.md,
                  paddingVertical: space.sm,
                  borderRadius: radius.sm,
                  backgroundColor: currentActual === 0 ? colors.primaryMuted : colors.surface,
                  borderWidth: 1,
                  borderColor: currentActual === 0 ? colors.primary : colors.border,
                }}
              >
                <Text
                  style={{
                    color: currentActual === 0 ? colors.primary : colors.textDim,
                    fontSize: 13,
                    lineHeight: 18,
                    fontWeight: "800",
                  }}
                >
                  None · 0
                </Text>
              </PressableScale>

              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Set used quantity to all ${line.qtyPlanned}`}
                onPress={() => {
                  void haptic.select();
                  onChangeActual?.(item.id, line.qtyPlanned);
                }}
                style={{
                  minHeight: tapMin,
                  justifyContent: "center",
                  paddingHorizontal: space.md,
                  paddingVertical: space.sm,
                  borderRadius: radius.sm,
                  backgroundColor: currentActual === line.qtyPlanned ? colors.primaryMuted : colors.surface,
                  borderWidth: 1,
                  borderColor: currentActual === line.qtyPlanned ? colors.primary : colors.border,
                }}
              >
                <Text
                  style={{
                    color: currentActual === line.qtyPlanned ? colors.primary : colors.textDim,
                    fontSize: 13,
                    lineHeight: 18,
                    fontWeight: "800",
                  }}
                >
                  All · {line.qtyPlanned}{line.unit ? ` ${line.unit}` : ""}
                </Text>
              </PressableScale>
            </View>
          )}
        </View>
      )}

      {line.discountApproved ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            backgroundColor: colors.surface,
            padding: 8,
            borderRadius: radius.sm,
          }}
        >
          <Text style={{ color: colors.success, fontSize: 13, fontWeight: "700" }}>
            ✓ Discount approved: {toPkrLabel(line.discountApproved)}
          </Text>
        </View>
      ) : line.discountRequested ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            backgroundColor: colors.surface,
            padding: 8,
            borderRadius: radius.sm,
          }}
        >
          <Text style={{ color: colors.high, fontSize: 13, fontWeight: "700" }}>
            ⏳ Discount requested: {toPkrLabel(line.discountRequested)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function InventoryList({
  items,
  editable,
  onChangeActual,
  onRemove,
  onDiscountPress,
}: {
  items: JobItem[];
  editable?: boolean;
  onChangeActual?: (id: string, qty: number) => void;
  onRemove?: (id: string) => void;
  onDiscountPress?: (item: JobItem) => void;
}) {
  const materials = items.filter((it) => !parseJobLine(it).isService);
  if (!materials.length) {
    return (
      <EmptyState
        icon={<Package size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />}
        title="No parts assigned yet"
        message="Tap Request inventory below to ask the warehouse for parts."
      />
    );
  }

  return (
    <View style={{ gap: space.sm }}>
      {materials.map((item) => (
        <LineCard
          key={item.id}
          item={item}
          editable={editable}
          onChangeActual={onChangeActual}
          onRemove={onRemove}
          onDiscountPress={onDiscountPress}
        />
      ))}
    </View>
  );
}

export function ServicesList({
  items,
  editable,
  onChangeActual,
  onChangeRate,
  onRemove,
}: {
  items: JobItem[];
  editable?: boolean;
  onChangeActual?: (id: string, qty: number) => void;
  onChangeRate?: (id: string, rate: number) => void;
  onRemove?: (id: string) => void;
}) {
  const services = items.filter((it) => parseJobLine(it).isService);
  if (!services.length) {
    return (
      <EmptyState
        icon={<Wrench size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />}
        title="No services added yet"
        message="Add the work done on this job so it can be billed correctly."
      />
    );
  }

  return (
    <View style={{ gap: space.sm }}>
      {services.map((item) => (
        <LineCard
          key={item.id}
          item={item}
          editable={editable}
          onChangeActual={onChangeActual}
          onChangeRate={onChangeRate}
          onRemove={onRemove}
        />
      ))}
    </View>
  );
}
