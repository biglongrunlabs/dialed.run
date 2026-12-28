/**
 * The credit a run's data owes Garmin when it came through Garmin's API:
 * "Garmin {model}", or "Garmin" while the model is unknown. Text in sentence
 * case, never the logo, capitals or mono.
 *
 * It draws nothing for any other run: a file the runner uploaded is theirs,
 * whatever device wrote it. In `ui/` because screens in several modules show a
 * run.
 */
export function GarminAttribution({
  deviceName,
}: Readonly<{ deviceName: string | undefined }>) {
  if (deviceName === undefined) return;
  return (
    <p data-part="garmin-attribution" className="m-0 text-small text-quiet">
      {deviceName}
    </p>
  );
}
