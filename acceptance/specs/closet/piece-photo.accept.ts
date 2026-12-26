import { ITS_RUNNER_ALONE, ok, pieceIn, spec, whoOpensPhoto } from "../../dsl";

/**
 * Covers: closet.piece-photo
 */
export default spec(
  "a piece's photo opens for its runner alone, until it is taken off",
  { surfaces: ["api"] },
  async ({ runner, newRunner, expect }) => {
    const another = await newRunner();
    const shoes = await pieceIn(runner, "Daily trainers", "shoes");
    expect(await runner.closet.photoOpens(shoes)).toBe(false);
    ok(await runner.closet.putPhotoOn(shoes));

    const opened = await whoOpensPhoto(
      { itsRunner: runner, another },
      (viewer) => viewer.closet.photoOpens(shoes),
      () => runner.closet.takePhotoOff(shoes),
    );
    expect(opened).toStrictEqual(ITS_RUNNER_ALONE);
  },
);
