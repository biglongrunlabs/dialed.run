/**
 * The app icon, as the document Icon Composer reads (DES-16a, #1968; design
 * 421): the website's [d] on ink, in the ruling's three layers (iOS-1 item 8).
 * The shapes are `public/favicon.svg`'s and the colours are the contract's.
 */
import { z } from "zod";

const color = z.object({ light: z.string() });
const contractSchema = z.object({ palette: z.record(z.string(), color) });

/**
 * What the favicon draws, in its order, and the role each colour has. All
 * three are the light theme's, since the icon is the same in both.
 */
const GROUND = "ink";
const SHAPES = [
  { layer: "brackets", role: "action" },
  { layer: "letter", role: "ground" },
  { layer: "brackets", role: "action" },
];

/**
 * The layers from the front one back.
 */
const LAYERS = ["letter", "brackets"];

/**
 * The brackets in the clear and tinted looks, which iOS draws from brightness
 * alone: pink is too dark there to see beside the letter (owner, 2026-12-23).
 */
const COLORLESS = { layer: "brackets", role: "hairline-2" };

/**
 * The favicon's own square, drawn at the 1024 points an icon is made at.
 */
const FRAME =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 512 512">';

/**
 * `#ff2d8a` as an icon document writes a colour.
 */
function iconColor(hex: string): string {
  const parts = [1, 3, 5].map((at) =>
    (Number.parseInt(hex.slice(at, at + 2), 16) / 255).toFixed(5),
  );
  return `srgb:${parts.join(",")},1.00000`;
}

/**
 * The icon document's files, by their path in it. It stops when the favicon
 * and the contract disagree about a colour or how many shapes there are.
 */
export function appIcon(
  contract: unknown,
  favicon: string,
): ReadonlyMap<string, string> {
  const { palette } = contractSchema.parse(contract);
  const colorOf = (role: string, drawn: string | undefined): string => {
    const ruled = palette[role]?.light;
    if (ruled === undefined || ruled !== drawn?.toLowerCase())
      throw new Error(`the favicon's ${String(drawn)} is not the contract's ${role}`);
    return ruled;
  };
  const ground = colorOf(GROUND, /<rect [^>]*fill="([^"]+)"/u.exec(favicon)?.[1]);
  const place = /<g transform="([^"]+)">/u.exec(favicon)?.[1];
  const drawn = Array.from(
    favicon.matchAll(/<path fill="([^"]+)" d="([^"]+)"/gu),
    ([, fill, d]) => ({ fill, d }),
  );
  if (place === undefined || drawn.length !== SHAPES.length)
    throw new Error("the favicon is not a ground, two brackets and a letter");

  const paths = SHAPES.map(({ layer, role }, at) => {
    const shape = drawn[at];
    return {
      layer,
      path: `<path fill="${colorOf(role, shape?.fill)}" d="${String(shape?.d)}"/>`,
    };
  });
  const images = LAYERS.map((layer) => {
    const own = paths.filter((shape) => shape.layer === layer);
    const text = own.map(({ path }) => path).join("");
    return [
      `Assets/${layer}.svg`,
      `${FRAME}<g transform="${place}">${text}</g></svg>\n`,
    ] as const;
  });

  const colorless = palette[COLORLESS.role]?.light;
  if (colorless === undefined)
    throw new Error(`the contract has no ${COLORLESS.role}`);

  const fill = { solid: iconColor(ground) };
  const document = {
    // Named for dark too, where iOS would put its own grey in place of ink.
    "fill-specializations": [
      { value: fill },
      { appearance: "dark", value: fill },
    ],
    // Flat: no bevel, shadow or see-through on the mark.
    groups: LAYERS.map((layer) => ({
      layers: [
        {
          // The icon format calls both looks "tinted".
          ...(layer === COLORLESS.layer && {
            "fill-specializations": [
              { appearance: "tinted", value: { solid: iconColor(colorless) } },
            ],
          }),
          glass: false,
          "image-name": `${layer}.svg`,
          name: layer,
        },
      ],
      shadow: { kind: "none", opacity: 0 },
      specular: false,
      translucency: { enabled: false, value: 0 },
    })),
    "supported-platforms": { squares: ["iOS"] },
  };
  return new Map([
    ["icon.json", `${JSON.stringify(document, undefined, 2)}\n`],
    ...images,
  ]);
}
