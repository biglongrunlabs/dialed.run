import { z } from "zod";

/**
 * Which form an expired session carried to log-in, as its notice names it.
 * `page` is any other form, said as "back where you were". Here because
 * `ui/use-form-submit` sends it and `modules/auth` parses it out of
 * log-in's URL, and `ui/` may not import a module.
 */
export const carriedFormSchema = z.enum(["run", "garment", "settings", "page"]);
export type CarriedForm = z.infer<typeof carriedFormSchema>;
