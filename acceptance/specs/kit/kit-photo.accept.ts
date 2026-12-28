import {
  ITS_RUNNER_ALONE,
  ok,
  spec,
  trainersJudged,
  whoOpensPhoto,
} from "../../dsl";

/**
 * Covers: kit.photo
 */
export default spec(
  "a photo on a shared kit opens for its runner alone while it is checked, until it is taken off",
  { surfaces: ["api"] },
  async ({ runner, newRunner, expect }) => {
    const another = await newRunner();
    const { kitId } = await trainersJudged(runner, "shared");
    const { photoId } = ok(await runner.runs.addPhotoTo(kitId));
    const photo = { kitId, photoId };

    const opened = await whoOpensPhoto(
      { itsRunner: runner, another },
      (viewer) => viewer.runs.photoOpens(photo),
      () => runner.runs.takePhotoOff(photo),
    );
    expect(opened).toStrictEqual(ITS_RUNNER_ALONE);
  },
);
