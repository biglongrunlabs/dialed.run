import type { JSX } from "react";

import { distanceUnitSchema, tempUnitSchema } from "../../../lib/contracts";
import type { DistanceUnit, TempUnit } from "../../../lib/contracts";
import { unitNames } from "../../../lib/contracts/measures";
import { ChoiceList } from "../../../ui";
import type { FieldProps } from "../../../ui";

/**
 * The two pairs' labels, exported so a form's error summary names each
 * field as its own legend does.
 */
export const UNIT_LABELS = {
  tempUnit: "Temperature",
  distanceUnit: "Distance",
};

/**
 * The segments' own words. Drawn only: each is said by its word,
 * "Fahrenheit" or "miles" (`unitNames()`), where a reader would spell the
 * symbol out.
 */
const TEMP_LABELS: Readonly<Record<TempUnit, string>> = {
  f: "°F",
  c: "°C",
};
const DISTANCE_LABELS: Readonly<Record<DistanceUnit, string>> = {
  mi: "mi",
  km: "km",
};

/**
 * The two unit pairs, which O1 and the units sub-page ask identically.
 */
export function UnitFields({
  tempUnit,
  distanceUnit,
  onTempUnit,
  onDistanceUnit,
  field,
  errors,
}: Readonly<{
  tempUnit: TempUnit | "";
  distanceUnit: DistanceUnit | "";
  onTempUnit: (value: TempUnit) => void;
  onDistanceUnit: (value: DistanceUnit) => void;
  field: (name: string) => FieldProps;
  /**
   * The two messages, if either field has one. Taken as a pair rather than
   * the whole `fieldErrors` map, so this cannot silently start reading a
   * field that is not its own.
   */
  errors: Readonly<{
    tempUnit?: string | undefined;
    distanceUnit?: string | undefined;
  }>;
}>): JSX.Element {
  return (
    <div data-part="units" className="flex flex-wrap gap-6">
      <ChoiceList
        name="tempUnit"
        legend={UNIT_LABELS.tempUnit}
        // One joined track with an ink thumb, mono capitals (N; R54·166.5;
        // #703 R2-ONB-04), as the Theme row is.
        layout="segmented"
        optionStep="sm"
        field={field}
        value={tempUnit}
        options={tempUnitSchema().options}
        optionLabels={TEMP_LABELS}
        optionSaid={unitNames().temp}
        onChange={onTempUnit}
        error={errors.tempUnit}
      />
      <ChoiceList
        name="distanceUnit"
        legend={UNIT_LABELS.distanceUnit}
        // One joined track with an ink thumb, mono capitals (N; R54·166.5;
        // #703 R2-ONB-04), as the Theme row is.
        layout="segmented"
        optionStep="sm"
        field={field}
        value={distanceUnit}
        options={distanceUnitSchema().options}
        optionLabels={DISTANCE_LABELS}
        optionSaid={unitNames().distance}
        onChange={onDistanceUnit}
        error={errors.distanceUnit}
      />
    </div>
  );
}
