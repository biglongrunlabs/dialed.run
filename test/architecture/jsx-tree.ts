/**
 * `src/`'s JSX as the page has it: which element an element is drawn in,
 * across component and file boundaries, and the classes it can wear
 * (#1587). A text scan sees one tag; whether that tag is a flex item, or is
 * drawn once per row, is written where its component is used.
 *
 * Read from the code with the TypeScript compiler, never run. What it cannot
 * read (a component from a package, a value handed on through an object) is
 * left out of an answer rather than guessed.
 */
import ts from "typescript";

import { isInstrumented } from "./source-text";

const CONFIG = ts.getParsedCommandLineOfConfigFile(
  "tsconfig.json",
  {},
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(
        ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      );
    },
  },
);

const OPTIONS: ts.CompilerOptions = { ...CONFIG?.options, noEmit: true };
const ROOT = process.cwd();
const PROBE = `${ROOT}/__probe__`;

export type Element = ts.JsxElement | ts.JsxSelfClosingElement;
type FunctionNode = ts.FunctionLikeDeclaration & { readonly body: ts.Node };

export function isElement(node: ts.Node): node is Element {
  return ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);
}

function isFunctionWithBody(node: ts.Node | undefined): node is FunctionNode {
  return (
    node !== undefined &&
    (ts.isFunctionDeclaration(node) ||
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node)) &&
    node.body !== undefined
  );
}

function opening(
  element: Element,
): ts.JsxOpeningElement | ts.JsxSelfClosingElement {
  return ts.isJsxElement(element) ? element.openingElement : element;
}

export function tagOf(element: Element): string {
  return opening(element).tagName.getText();
}

/**
Whether a tag is the page's own (`span`), not a component (`Mono`).
*/
export function isIntrinsic(element: Element): boolean {
  return /^[a-z]/u.test(tagOf(element));
}

/**
An attribute's value, or undefined when the element does not carry it.
*/
export function attributeOf(
  element: Element,
  name: string,
): ts.Expression | undefined {
  for (const attribute of opening(element).attributes.properties) {
    if (!ts.isJsxAttribute(attribute) || attribute.name.getText() !== name) {
      continue;
    }
    const { initializer } = attribute;
    return initializer !== undefined && ts.isJsxExpression(initializer)
      ? initializer.expression
      : initializer;
  }
  return undefined;
}

export function eachNode(node: ts.Node, act: (child: ts.Node) => void): void {
  ts.forEachChild(node, (child) => {
    act(child);
    eachNode(child, act);
  });
}

/**
What `fn` returns, less what a function inside it returns.
*/
function returnedBy(fn: FunctionNode): ts.Expression[] {
  if (!ts.isBlock(fn.body)) return ts.isExpression(fn.body) ? [fn.body] : [];
  const found: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression !== undefined) {
      found.push(node.expression);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn.body, visit);
  return found;
}

/**
Whether a function is written where it is given away: `rows.map(…)`, or a prop.
*/
function isHandedOn(fn: FunctionNode): boolean {
  return ts.isCallExpression(fn.parent) || ts.isJsxExpression(fn.parent);
}

/**
Whether a call runs its function once per item: `rows.map(…)`.
*/
function isEachOf(call: ts.CallExpression): boolean {
  return (
    ts.isPropertyAccessExpression(call.expression) &&
    ["map", "flatMap"].includes(call.expression.name.text)
  );
}

export class JsxTree {
  private readonly checker: ts.TypeChecker;
  private readonly root: string;
  private readonly uses = new Map<ts.Node, ts.Identifier[]>();
  readonly elements: Element[] = [];
  readonly sources: ts.SourceFile[] = [];

  constructor(program: ts.Program, root: string) {
    this.root = root;
    this.checker = program.getTypeChecker();
    for (const source of program.getSourceFiles()) {
      if (
        !source.fileName.startsWith(`${root}/src/`) ||
        !source.fileName.endsWith(".tsx") ||
        // Stryker's rewrite of a file is not what a person wrote.
        isInstrumented(source.text)
      ) {
        continue;
      }
      this.sources.push(source);
      eachNode(source, (node) => {
        if (isElement(node)) this.elements.push(node);
        if (ts.isIdentifier(node)) this.noteUse(node);
      });
    }
  }

  private noteUse(name: ts.Identifier): void {
    if (
      ts.isImportSpecifier(name.parent) ||
      ts.isJsxClosingElement(name.parent)
    )
      return;
    const declaration = this.declarationOf(name);
    if (declaration === undefined || declaration === name.parent) return;
    const known = this.uses.get(declaration);
    if (known === undefined) this.uses.set(declaration, [name]);
    else known.push(name);
  }

  private functionOf(name: ts.Node): FunctionNode | undefined {
    const declaration = this.declarationOf(name);
    const value =
      declaration !== undefined && ts.isVariableDeclaration(declaration)
        ? declaration.initializer
        : declaration;
    return isFunctionWithBody(value) ? value : undefined;
  }

  /**
  Where `src/` declares the thing `name` names.
  */
  private declarationOf(name: ts.Node): ts.Declaration | undefined {
    let symbol = ts.isShorthandPropertyAssignment(name.parent)
      ? this.checker.getShorthandAssignmentValueSymbol(name.parent)
      : this.checker.getSymbolAtLocation(name);
    if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) {
      symbol = this.checker.getAliasedSymbol(symbol);
    }
    const declaration = symbol?.valueDeclaration;
    return declaration
      ?.getSourceFile()
      .fileName.startsWith(`${this.root}/src/`) === true
      ? declaration
      : undefined;
  }

  /**
   * The elements `component` draws the prop `name` in, as the expressions
   * that read it.
   */
  private slotsOf(component: FunctionNode, name: string): ts.Node[] {
    const slots: ts.Node[] = [];
    eachNode(component.body, (node) => {
      if (
        ts.isIdentifier(node) &&
        node.text === name &&
        this.isProp(node, component)
      ) {
        slots.push(node);
      }
    });
    return slots;
  }

  /**
  Whether `name` is one of `component`'s props, read as `x` or `props.x`.
  */
  private isProp(name: ts.Identifier, component: FunctionNode): boolean {
    const read = ts.isPropertyAccessExpression(name.parent)
      ? name.parent.expression
      : name;
    let at: ts.Node | undefined = this.declarationOf(read);
    while (at !== undefined && !ts.isParameter(at)) {
      if (ts.isFunctionLike(at)) return false;
      at = at.parent;
    }
    return at !== undefined && component.parameters.includes(at);
  }

  /**
   * Where what `at` holds is drawn, when that is somewhere else: its
   * component's uses, its variable's, or the prop it is given as.
   */
  private drawnAs(at: ts.Node, prop: string): readonly ts.Node[] | undefined {
    const { parent } = at;
    if (isFunctionWithBody(at)) {
      return isHandedOn(at) ? undefined : this.drawnFrom(at);
    }
    // A value handed on through an object is not followed.
    if (ts.isPropertyAssignment(parent)) return [];
    if (ts.isVariableDeclaration(parent)) return this.usesOf(parent);
    if (!isElement(parent)) return undefined;
    const component = this.componentOf(parent);
    return component === undefined ? [] : this.slotsOf(component, prop);
  }

  private repeatsFrom(
    node: ts.Node,
    path: readonly (Element | ts.CallExpression)[],
    isInList: boolean,
    isSame: (path: readonly (Element | ts.CallExpression)[]) => boolean,
  ): boolean {
    let isRow = isInList;
    for (let at = node; !ts.isSourceFile(at); at = at.parent) {
      if (!isFunctionWithBody(at)) continue;
      if (ts.isCallExpression(at.parent)) isRow ||= isEachOf(at.parent);
      else {
        return (
          this.drawnFrom(at).some(
            (use) =>
              !path.includes(use) &&
              this.repeatsFrom(use, [...path, use], isRow, isSame),
          ) ||
          (isRow && isSame(path))
        );
      }
    }
    return isRow && isSame(path);
  }

  /**
   * Whether `value` is written in the code, where `path` is what draws the
   * component it is in, and what draws that.
   */
  private isFixed(
    value: ts.Node,
    path: readonly (Element | ts.CallExpression)[],
  ): boolean {
    if (ts.isStringLiteralLike(value)) return true;
    if (ts.isTemplateExpression(value)) {
      return value.templateSpans.every((span) =>
        this.isFixed(span.expression, path),
      );
    }
    if (ts.isPropertyAccessExpression(value)) {
      return this.isFixedName(value.name, path);
    }
    if (ts.isIdentifier(value)) return this.isFixedName(value, path);
    return (
      ts.isCallExpression(value) &&
      value.arguments.length > 0 &&
      value.arguments.every((argument) => this.isFixed(argument, path))
    );
  }

  private isFixedName(
    name: ts.Node,
    path: readonly (Element | ts.CallExpression)[],
  ): boolean {
    const [use, ...outer] = path;
    const declaration = this.declarationOf(name);
    if (
      declaration !== undefined &&
      (ts.isVariableDeclaration(declaration) ||
        ts.isPropertyAssignment(declaration)) &&
      declaration.initializer !== undefined
    ) {
      return this.isFixed(declaration.initializer, path);
    }
    if (use === undefined || !isElement(use)) return false;
    const given = attributeOf(use, name.getText());
    return given !== undefined && this.isFixed(given, outer);
  }

  private usesOf(declaration: ts.Node): ts.Identifier[] {
    return this.uses.get(declaration) ?? [];
  }

  /**
   * What `node` comes out as, one for each way its conditions fall, or
   * undefined for a node that is all of its parts.
   */
  private waysOf(node: ts.Node): readonly ts.Node[] | undefined {
    if (ts.isConditionalExpression(node))
      return [node.whenTrue, node.whenFalse];
    if (ts.isBinaryExpression(node) || ts.isJsxAttributes(node)) return [];
    if (isFunctionWithBody(node)) return returnedBy(node);
    if (ts.isIdentifier(node)) {
      const declaration = this.declarationOf(node);
      return declaration !== undefined &&
        ts.isVariableDeclaration(declaration) &&
        declaration.initializer !== undefined
        ? [declaration.initializer]
        : [];
    }
    const called = ts.isCallExpression(node)
      ? this.functionOf(node.expression)
      : undefined;
    return called === undefined ? undefined : [called];
  }

  /**
   * Every word a class expression can come out as, whichever way its
   * conditions fall: constants, tables of them and class functions are
   * followed to where `src/` writes them.
   */
  private wordsOf(
    value: ts.Node | undefined,
    isHandedOnIncluded: boolean,
    seen = new Set<ts.Node>(),
  ): string[] {
    if (value === undefined || seen.has(value)) return [];
    seen.add(value);
    return ts.isStringLiteralLike(value) ||
      ts.isTemplateHead(value) ||
      ts.isTemplateMiddleOrTemplateTail(value)
      ? value.text.split(/\s+/u).filter((word) => word !== "")
      : this.partsOf(value, isHandedOnIncluded).flatMap((part) =>
          this.wordsOf(part, isHandedOnIncluded, seen),
        );
  }

  private partsOf(value: ts.Node, isHandedOnIncluded: boolean): ts.Node[] {
    if (ts.isConditionalExpression(value)) {
      return [value.whenTrue, value.whenFalse];
    }
    if (ts.isElementAccessExpression(value)) return [value.expression];
    if (ts.isPropertyAssignment(value)) return [value.initializer];
    if (ts.isPropertyAccessExpression(value)) {
      return [this.declarationOf(value.name) ?? value.expression];
    }
    if (ts.isIdentifier(value)) return this.valuesOf(value, isHandedOnIncluded);
    if (ts.isCallExpression(value)) {
      const called = this.functionOf(value.expression);
      return called === undefined
        ? [value.expression, ...value.arguments]
        : [...returnedBy(called), ...value.arguments];
    }
    const parts: ts.Node[] = [];
    ts.forEachChild(value, (part) => {
      parts.push(part);
    });
    return parts;
  }

  /**
   * What `name` can hold: its own initializer, or, for a component's prop,
   * what each place that draws the component gives it.
   */
  private valuesOf(
    name: ts.Identifier,
    isHandedOnIncluded: boolean,
  ): ts.Node[] {
    const declaration = this.declarationOf(name);
    if (declaration === undefined) return [];
    if (ts.isVariableDeclaration(declaration)) {
      return declaration.initializer === undefined
        ? []
        : [declaration.initializer];
    }
    const component = ts.findAncestor(declaration, (at) =>
      ts.isParameter(at),
    )?.parent;
    return isHandedOnIncluded && isFunctionWithBody(component)
      ? this.drawnFrom(component).flatMap((use) =>
          isElement(use) ? (attributeOf(use, name.text) ?? []) : [],
        )
      : [];
  }

  componentOf(element: Element): FunctionNode | undefined {
    return isIntrinsic(element)
      ? undefined
      : this.functionOf(opening(element).tagName);
  }

  /**
   * The page's own elements `node` is drawn directly inside, one for each
   * place it can be drawn.
   */
  parentsOf(node: ts.Node, seen = new Set<ts.Node>()): Element[] {
    if (seen.has(node)) return [];
    seen.add(node);
    let prop = "children";
    for (let at = node; !ts.isSourceFile(at); at = at.parent) {
      const { parent } = at;
      if (ts.isJsxAttribute(parent)) prop = parent.name.getText();
      if (isElement(parent) && isIntrinsic(parent)) {
        return prop === "children" ? [parent] : [];
      }
      const drawn = this.drawnAs(at, prop);
      if (drawn !== undefined) {
        return drawn.flatMap((use) => this.parentsOf(use, seen));
      }
    }
    return [];
  }

  /**
   * Whether `value`, on `element`, is the same for every row of a list the
   * element is drawn in: nothing in it comes from the row, or from
   * `useId()`.
   */
  repeats(element: Element, value: ts.Expression): boolean {
    return this.repeatsFrom(element, [], false, (path) =>
      this.isFixed(value, path),
    );
  }

  /**
  The elements and calls that draw what `fn` returns.
  */
  drawnFrom(fn: FunctionNode): (Element | ts.CallExpression)[] {
    const declaration = ts.isVariableDeclaration(fn.parent) ? fn.parent : fn;
    return this.usesOf(declaration).flatMap<Element | ts.CallExpression>(
      (use) => {
        const { parent } = use;
        if (ts.isJsxSelfClosingElement(parent)) return [parent];
        if (ts.isJsxOpeningElement(parent)) return [parent.parent];
        return ts.isCallExpression(parent) && parent.expression === use
          ? [parent]
          : [];
      },
    );
  }

  /**
   * The page's own elements `element` puts on the page: itself, or what its
   * component returns.
   */
  rootsOf(element: Element, seen = new Set<ts.Node>()): Element[] {
    if (isIntrinsic(element)) return [element];
    const component = this.componentOf(element);
    if (component === undefined || seen.has(component)) return [];
    seen.add(component);
    const roots: Element[] = [];
    const visit = (node: ts.Node): void => {
      if (isElement(node)) roots.push(...this.rootsOf(node, seen));
      else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
    };
    for (const value of returnedBy(component)) visit(value);
    return roots;
  }

  /**
   * Whether `node` always draws an element that answers `isWanted`,
   * whichever way its conditions fall. A list is taken to have a row.
   */
  isAlwaysDrawing(
    node: ts.Node,
    isWanted: (inner: Element) => boolean,
    seen: readonly ts.Node[] = [],
  ): boolean {
    if (seen.includes(node)) return false;
    if (isElement(node) && isWanted(node)) return true;
    const path = [...seen, node];
    const isDrawing = (part: ts.Node): boolean =>
      this.isAlwaysDrawing(part, isWanted, path);
    const every = this.waysOf(node);
    if (every !== undefined) {
      return every.length > 0 && every.every((way) => isDrawing(way));
    }
    const component = isElement(node) ? this.componentOf(node) : undefined;
    let isDrawn = component !== undefined && isDrawing(component);
    ts.forEachChild(node, (part) => {
      isDrawn ||= isDrawing(part);
    });
    return isDrawn;
  }

  /**
   * The classes `element` can wear. A class its component is handed is one
   * of them, unless `isHandedOnIncluded` is false.
   */
  classesOf(element: Element, isHandedOnIncluded = true): string[] {
    return this.wordsOf(attributeOf(element, "className"), isHandedOnIncluded);
  }

  site(node: ts.Node): string {
    const source = node.getSourceFile();
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    return `${source.fileName.slice(this.root.length + 1)}:${String(line + 1)}`;
  }
}

/**
Every component of the app.
*/
export function appTree(): JsxTree {
  return new JsxTree(ts.createProgram(CONFIG?.fileNames ?? [], OPTIONS), ROOT);
}

/**
A tree of `files` (paths under `src/`), read from memory.
*/
export function probeTree(files: Readonly<Record<string, string>>): JsxTree {
  const contents = new Map(
    Object.entries(files).map(([name, code]) => [`${PROBE}/${name}`, code]),
  );
  const host = ts.createCompilerHost(OPTIONS);
  const readFile = host.readFile.bind(host);
  host.readFile = (name) => contents.get(name) ?? readFile(name);
  host.fileExists = (name) => contents.has(name) || ts.sys.fileExists(name);
  host.directoryExists = (name) =>
    name.startsWith(PROBE) || ts.sys.directoryExists(name);
  return new JsxTree(
    ts.createProgram(
      Object.keys(files).map((name) => `${PROBE}/${name}`),
      { ...OPTIONS, types: [] },
      host,
    ),
    PROBE,
  );
}
