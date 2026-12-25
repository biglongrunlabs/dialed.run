import { ok, spec } from "../../dsl";

/**
 * Covers: session.sign-out-everywhere
 */
export default spec(
  "a runner signs out everywhere, and is signed out on their other device too",
  { surfaces: ["api"] },
  async ({ runner, newRunner, expect }) => {
    const another = await newRunner();
    ok(await another.session.signIn("own"));

    const phone = runner.session;
    const laptop = phone.onAnotherDevice();
    ok(await phone.signIn("own"));
    ok(await laptop.signIn("own"));
    expect(await laptop.signedInAs()).toBe(runner.handle);

    ok(await phone.signOutEverywhere());
    expect(await phone.signedInAs()).toBeUndefined();
    expect(await laptop.signedInAs()).toBeUndefined();
    expect(await another.session.signedInAs()).toBe(another.handle);
  },
);
