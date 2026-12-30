import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { lastNameOf, SourceTree, takenBy, treeOf } from "./source-tree";

/**
 * Every error class the server throws, against what the app's API says of
 * one (design 378, `src/modules/api/thrown.ts`). A new class fails here
 * until it is given a code in `refusalOf` or listed as a reported 500.
 *
 * An error class extends one whose name ends in `Error`, or another error
 * class of the app's, however far down. A component's (`.tsx`) is thrown in
 * the browser, for its own form. Read from the
 * parsed source; `api-thrown.test.ts` asks `refusalOf` itself, in Workers.
 */
/**
The classes `refusalOf` answers with a code.
*/
const REFUSALS = [
  "ControlRefusal",
  "DeniedLinkError",
  "InvalidPhotoError",
  "PhotoRefusedError",
  "PhotoValidationError",
  "UnusablePieceError",
];

/**
 * The classes that stay a reported 500, or that a row's own code answers
 * before the map is asked (`NotFoundError`, `UpstreamUnavailable`, the
 * session gate's). When a row starts to call something that throws one of
 * these as a refusal, it moves to `refusalOf`.
 */
const NOT_MAPPED = [
  "AccessRefused",
  "AccountClosedRefusal",
  "AccountLeavingError",
  "AdminRequiredError",
  "AuthFieldError",
  "AuthRejected",
  "AuthRequiredError",
  "BadDayError",
  "BodyTooLarge",
  "CountFailedError",
  "EmailUnconfirmedError",
  "ExtractionConflictError",
  "FieldNotOnPieceError",
  "ForbiddenError",
  "GarminUnavailable",
  "ImportUploadError",
  "ModelUnavailableError",
  "ModerationError",
  "ModerationShapeError",
  "NotFoundError",
  "NotVisibleError",
  "PageFetchError",
  "ProxyBusyError",
  "PublicSuffixError",
  "ResetLinkExpired",
  "RunNotFoundError",
  "RunParseError",
  "SelfBlockError",
  "ServerFnArgumentRefused",
  "SettingsSectionNotFound",
  "StravaApiError",
  "SystemAccountError",
  "TermsNotAcceptedError",
  "UnreadableAnswerError",
  "UnstampedPlaceError",
  "UnzipError",
  "UpstreamError",
  "UpstreamUnavailable",
  "VitalsRefusedError",
  "WeatherBudgetSpentError",
  "WeatherUnavailableError",
];

interface Declared {
  readonly name: string;
  readonly base: string;
}

/**
Each class a tree declares and what it extends, by the name its own module
gives that.
*/
function classesIn(tree: SourceTree): Declared[] {
  return tree.naming("extends").flatMap((file) => {
    const taken = takenBy(file);
    return pickNodes(file, (node) => {
      if (!ts.isClassLike(node)) return;
      const base = node.heritageClauses?.find(
        ({ token }) => token === ts.SyntaxKind.ExtendsKeyword,
      )?.types[0];
      if (base === undefined) return;
      const written = lastNameOf(base.expression) ?? "";
      const imported = taken.find(({ local }) => local === written);
      return {
        name: node.name?.text ?? nameHolding(node),
        base: imported?.name ?? written,
      };
    });
  });
}

/**
What a class with no name of its own is held by.
*/
function nameHolding({ parent }: ts.ClassLikeDeclaration): string {
  return ts.isVariableDeclaration(parent) ? parent.name.getText() : "(unnamed)";
}

/**
The error classes a tree declares, in name order.
*/
function errorClassesIn(tree: SourceTree): string[] {
  const classes = classesIn(tree);
  const isError = ({ base }: Declared, seen: readonly string[] = []): boolean =>
    base.endsWith("Error") ||
    (!seen.includes(base) &&
      classes.some(
        (other) => other.name === base && isError(other, [...seen, base]),
      ));
  return classes
    .filter((declared) => isError(declared))
    .map(({ name }) => name)
    .toSorted((a, b) => a.localeCompare(b));
}

describe("the server's error classes", () => {
  it("are each a refusal or listed as none", () => {
    const declared = errorClassesIn(treeOf("src/{lib,modules}/**/*.ts"));
    // `CodedError` is the base the coded ones extend, never thrown itself.
    expect(declared.filter((name) => name !== "CodedError")).toStrictEqual(
      [...REFUSALS, ...NOT_MAPPED].toSorted((a, b) => a.localeCompare(b)),
    );
  });

  it.each([
    ["Error", "class A extends Error {}"],
    ["a coded error", "export class A extends CodedError<X> {}"],
    ["one, with a type of its own", "class A<T> extends CodedError<T> {}"],
    ["one of a module", "class A extends errors.CodedError {}"],
    [
      "one it calls something else",
      'import { CodedError as Base } from "./b";\nclass A extends Base {}',
    ],
    [
      "another's child",
      "class A extends Refusal {}\nclass Refusal extends Error {}",
    ],
    ["one, held in a variable", "const A = class extends Error {};"],
  ])("reads a class that extends %s", (_, source) => {
    expect(
      errorClassesIn(new SourceTree({ "src/lib/a.ts": source })),
    ).toContain("A");
  });

  it("leaves out any other class", () => {
    const source = `
      class Base {}
      class B extends Base {}
      class Round extends Trip {}
      class Trip extends Round {}
      // class C extends Error {}
      const said = "class D extends Error {}";`;
    expect(
      errorClassesIn(new SourceTree({ "src/lib/a.ts": source })),
    ).toStrictEqual([]);
  });
});
