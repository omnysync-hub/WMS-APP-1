import { useState } from "react";
import { Text, View } from "react-native";
import { ChevronDown, Package, Wrench } from "lucide-react-native";
import { IconTile, Stepper } from "@/components/ui/Look";
import { EmptyState } from "@/components/ui/EmptyState";
import { PressableScale } from "@/components/ui/PressableScale";
import { TextField } from "@/components/ui/TextField";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { colors, space, tapMin, icon } from "@/constants/theme";
import { formatMoney, parseJobLine, toPkrLabel } from "@/lib/jobLineFormat";
import { haptic } from "@/lib/haptics";
import type { JobItem } from "@/types";

function LineCard({
  item,
  editable,
  onChangeActual,
  onChangeRate,
  divided,
}: {
  item: JobItem;
  editable?: boolean;
  onChangeActual?: (id: string, qty: number) => void;
  onChangeRate?: (id: string, rate: number) => void;
  divided?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const line = parseJobLine(item);
  const currentActual = line.qtyActual != null ? Number(line.qtyActual) : 0;
  const isLeftover = !line.isService && line.qtyPlanned > currentActual;

  const handleStep = (delta: number) => {
    void haptic.select();
    const max = line.qtyPlanned > 0 ? line.qtyPlanned : 999;
    const next = Math.min(max, Math.max(0, currentActual + delta));
    onChangeActual?.(item.id, next);
  };

  const unit = line.unit && line.unit.toLowerCase() !== "service" ? ` ${line.unit}` : "";
  // The section already says these are services.
  const tags = line.tags.filter((t) => t !== "Service");
  const serviceQty = line.qtyActual ?? line.qtyPlanned ?? 1;
  const canEditService = line.isService && !line.isEquipment && !!editable;
  const Icon = line.isService ? Wrench : Package;
  const quick = (label: string, qty: number) => (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`Set used quantity to ${qty}`}
      accessibilityState={{ selected: currentActual === qty }}
      onPress={() => {
        void haptic.select();
        onChangeActual?.(item.id, qty);
      }}
      style={{ minHeight: tapMin, minWidth: tapMin, alignItems: "center", justifyContent: "center", paddingHorizontal: space.sm }}
    >
      <Text style={{ color: currentActual === qty ? colors.focus : colors.textMuted, fontSize: 15, lineHeight: 21, fontWeight: "600" }}>{label}</Text>
    </PressableScale>
  );

  const summary = (
    <>
      <IconTile><Icon size={icon.row} strokeWidth={icon.stroke} color={colors.focus} /></IconTile>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: colors.text, fontWeight: "600", fontSize: 16, lineHeight: 22 }}>{line.title}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20, fontVariant: ["tabular-nums"] }}>
          {line.unitRate != null ? formatMoney(line.unitRate) : "No price"} × {line.isService ? serviceQty : currentActual}{unit}
        </Text>
        {line.subtitle ? <Text style={{ color: colors.textDim, fontSize: 13, lineHeight: 18 }}>Added by {line.subtitle}</Text> : null}
      </View>
      <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontWeight: "700", fontSize: 16, lineHeight: 22, textAlign: "right", fontVariant: ["tabular-nums"] }}>{formatMoney(line.lineTotal)}</Text>
    </>
  );

  return (
    <View style={{ paddingVertical: space.md, borderTopWidth: divided ? 1 : 0, borderTopColor: colors.divider, gap: space.sm }}>
      {canEditService ? (
        <PressableScale accessibilityRole="button" accessibilityLabel={`${line.title}, change rate or quantity`} accessibilityState={{ expanded: open }} onPress={() => setOpen((v) => !v)} style={{ flexDirection: "row", alignItems: "center", gap: space.md, minHeight: tapMin }}>
          {summary}
          <ChevronDown size={icon.inline} color={colors.textDim} style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }} />
        </PressableScale>
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>{summary}</View>
      )}

      {tags.length > 0 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {tags.map((t) => (
            <StatusBadge
              key={t}
              label={t}
              tone={t.includes("approved") || t === "Issued" ? "Approved" : t.includes("pending") ? "Pending" : t === "Equipment" ? "InProgress" : "normal"}
            />
          ))}
        </View>
      ) : null}

      {canEditService && open ? (
        <View style={{ flexDirection: "row", gap: space.md }}>
          <View style={{ flex: 1 }}>
            <Text style={small}>Rate (PKR)</Text>
            <TextField
              accessibilityLabel={`Rate for ${line.title}`}
              keyboardType="decimal-pad"
              value={String(line.unitRate ?? 0)}
              onChangeText={(t) => onChangeRate?.(item.id, Number(t.replace(/[^0-9.]/g, "")) || 0)}
              style={{ fontWeight: "700", minHeight: 56 }}
            />
          </View>
          <View style={{ flex: 1.3 }}>
            <Text style={small}>Quantity</Text>
            {/* No silent floor when typing: an emptied/zero quantity stays
                visible and is blocked by the save/complete validation. */}
            <Stepper
              label="service quantity"
              value={String(serviceQty)}
              onText={(t) => onChangeActual?.(item.id, Number(t.replace(/[^0-9.]/g, "")) || 0)}
              onStep={(delta) => onChangeActual?.(item.id, delta < 0 ? Math.max(1, Number(serviceQty) - 1) : Number(serviceQty) + 1)}
            />
          </View>
        </View>
      ) : null}

      {!line.isService ? (
        <View style={{ gap: space.xs }}>
          <Text style={{ ...small, marginBottom: 0 }}>
            {currentActual === 0
              ? `None of ${line.qtyPlanned}${unit} used yet, not billed`
              : isLeftover
                ? `${currentActual} of ${line.qtyPlanned}${unit} used, ${line.qtyPlanned - currentActual}${unit} to return`
                : `All ${currentActual}${unit} used`}
          </Text>
          {editable ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
              <Stepper
                label="used quantity"
                value={String(currentActual)}
                onText={(t) => {
                  const raw = Number(t.replace(/[^0-9.]/g, "")) || 0;
                  onChangeActual?.(item.id, Math.min(line.qtyPlanned > 0 ? line.qtyPlanned : 999, raw));
                }}
                onStep={handleStep}
                style={{ flex: 1 }}
              />
              {line.qtyPlanned > 0 ? quick("None", 0) : null}
              {line.qtyPlanned > 0 ? quick("All", line.qtyPlanned) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {line.discountApproved ? (
        <Text style={{ color: colors.focus, fontSize: 14, lineHeight: 20, fontWeight: "600" }}>Discount approved: {toPkrLabel(line.discountApproved)}</Text>
      ) : line.discountRequested ? (
        <Text style={{ color: colors.high, fontSize: 14, lineHeight: 20, fontWeight: "600" }}>Discount requested: {toPkrLabel(line.discountRequested)}</Text>
      ) : null}
    </View>
  );
}

const small = { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginBottom: space.xs } as const;

export function InventoryList({
  items,
  editable,
  onChangeActual,
}: {
  items: JobItem[];
  editable?: boolean;
  onChangeActual?: (id: string, qty: number) => void;
}) {
  const materials = items.filter((it) => !parseJobLine(it).isService);
  if (!materials.length) {
    return (
      <EmptyState
        icon={<Package size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />}
        title="No parts assigned yet"
        message="Tap Request inventory above to ask the warehouse for parts."
      />
    );
  }

  return (
    <View>
      {materials.map((item, i) => (
        <LineCard
          key={item.id}
          item={item}
          divided={i > 0}
          editable={editable}
          onChangeActual={onChangeActual}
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
}: {
  items: JobItem[];
  editable?: boolean;
  onChangeActual?: (id: string, qty: number) => void;
  onChangeRate?: (id: string, rate: number) => void;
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
    <View>
      {services.map((item, i) => (
        <LineCard
          key={item.id}
          item={item}
          divided={i > 0}
          editable={editable}
          onChangeActual={onChangeActual}
          onChangeRate={onChangeRate}
        />
      ))}
    </View>
  );
}
