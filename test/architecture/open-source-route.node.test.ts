import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { attributeOf, tagOf } from "./jsx-tree";
import { elementsIn, namedAs, optionOf, routesIn } from "./routes";
import { readCode } from "./server-functions";
import { appTree, treeOf } from "./source-tree";

/**
 * `/open-source` is a registered route (plan C9): the marketing site and
 * D-137 send people to `app.dialed.run/open-source`, so a page that stops
 * being registered is a dead link on another host, which nothing in this
 * repo would otherwise notice.
 *
 * A route, and the route tree that imports every route, cannot be imported
 * by a test, so both are read from their code. The typed `Link`s to it (the
 * signed-out footer, Settings › About) are the compiler's half of the same
 * check.
 */
const ADDRESS = "/open-source";

const TREE = appTree();
const routes = routesIn(TREE).filter(({ address }) => address === ADDRESS);

/**
The generated tree's interfaces that hold the page, by its address.
*/
function interfacesNaming(address: string): string[] {
  const file = treeOf("src/routeTree.gen.ts").file("src/routeTree.gen.ts");
  return file === undefined
    ? []
    : pickNodes(file, (node) =>
        ts.isInterfaceDeclaration(node) &&
        node.members.some(
          ({ name }) =>
            name !== undefined &&
            ts.isStringLiteral(name) &&
            name.text === address,
        )
          ? node.name.text
          : undefined,
      );
}

describe("/open-source", () => {
  it("is one file route at /open-source, in the generated tree", () => {
    expect(routes.map(({ file }) => file.fileName)).toEqual([
      "src/routes/open-source.tsx",
    ]);
    expect(interfacesNaming(ADDRESS)).toEqual([
      "FileRoutesByFullPath",
      "FileRoutesByTo",
      "FileRoutesById",
      "FileRoutesByPath",
    ]);
    expect(interfacesNaming("/open-sauce")).toEqual([]);
  });

  it("loads its page through the account module and draws it with the bell", () => {
    const [route] = routes;
    if (route === undefined) throw new Error("no route");
    const loader = optionOf(TREE, route, "loader");
    expect(
      loader === undefined ? [] : readCode(loader.file, loader.node).calls,
    ).toMatchObject([
      { name: "openSourcePageLoader", from: "src/modules/account/functions" },
    ]);
    const component = optionOf(TREE, route, "component");
    const [page, ...rest] =
      component === undefined ? [] : elementsIn(component.node);
    if (page === undefined) throw new Error("no page");
    expect(rest).toEqual([]);
    expect(namedAs(route.file, tagOf(page))).toBe("OpenSourcePage");
    expect(attributeOf(page, "bell")?.getText()).toBe("NotificationBell");
  });
});
