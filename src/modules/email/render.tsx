import { convert } from "html-to-text";
import { renderToStaticMarkup } from "react-dom/server";

import type { EmailTemplate } from "../../lib/contracts/email";
import { emailContent, type EmailLinks } from "./content";
import { EmailLayout } from "./EmailLayout";

export interface RenderedEmail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

/**
 * One email, as the two bodies every message carries: HTML, and plain text
 * for clients that show no HTML and spam filters that mark its absence. The
 * text is derived from the HTML, so the two cannot say different things.
 *
 * Not `@react-email/render`: it imports Prettier's standalone build at
 * module scope, most of a megabyte in the Worker.
 */
export function renderEmail(
  template: EmailTemplate,
  links: EmailLinks,
): RenderedEmail {
  const content = emailContent(template, links);
  const html = `<!DOCTYPE html>${renderToStaticMarkup(<EmailLayout content={content} />)}`;
  return {
    subject: content.subject,
    html,
    // The preview line is for the inbox list only: in the text body it
    // would say the body twice.
    text: convert(html, {
      selectors: [{ selector: "div[data-skip-in-text=true]", format: "skip" }],
    }),
  };
}
