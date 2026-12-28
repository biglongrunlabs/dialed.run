import type { JSX } from "react";

/**
 * The two hash-sharing services the FTC points people to, by the age of
 * whoever is in the image when it was taken: StopNCII for adults, NCMEC's
 * Take It Down for minors. Each fingerprints the image on the person's own
 * device and shares only the fingerprint with the platforms that take part.
 */
const SERVICES = [
  {
    name: "StopNCII.org",
    href: "https://stopncii.org/",
    who: "if the person in it was 18 or over when it was taken",
  },
  {
    name: "Take It Down",
    href: "https://takeitdown.ncmec.org/",
    who: "if they were under 18",
  },
] as const;

/**
 * Where else to go (D-147): a removal here covers this site only. The age is
 * that of the person in the image, when it was taken, not the reader's.
 *
 * Anchors, not the router's `Link`, because they are external. They open in
 * the same tab: nothing would mark a new one, and Back returns to the receipt.
 * `noreferrer` keeps the receipt's address out of the service's logs.
 */
export function ElsewhereHelp(): JSX.Element {
  const [adults, minors] = SERVICES;
  return (
    <p
      data-part="elsewhere-help"
      className="m-0 border-t border-hairline pt-4 text-small text-quiet"
    >
      If it&apos;s on other sites too, these free services can help stop it
      spreading: <Service service={adults} />, <Service service={minors} />.
      Each makes a fingerprint of the image on your own device; the image never
      leaves it.
    </p>
  );
}

function Service({
  service,
}: Readonly<{ service: (typeof SERVICES)[number] }>): JSX.Element {
  return (
    <>
      <a
        data-target="inline"
        href={service.href}
        rel="noreferrer"
        className="font-bold text-ink underline underline-offset-4"
      >
        {service.name}
      </a>{" "}
      {service.who}
    </>
  );
}
