/**
 * What a type written in a file says, by its syntax alone: a prop's type,
 * and a row's columns (#1663, design 506). Only the file's own types are
 * read. One it can't read is said to be, never guessed.
 */
import ts from "typescript";

import { patternNames } from "../../scripts/build-on-call/bindings";
import { pickNodes } from "../../scripts/diagrams/syntax";
import { textOf } from "./source-tree";

/**
A type the file declares, or undefined.
*/
function typeNamed(name: ts.Identifier): ts.Node | undefined {
  return name
    .getSourceFile()
    .statements.find(
      (statement) =>
        (ts.isInterfaceDeclaration(statement) ||
          ts.isTypeAliasDeclaration(statement)) &&
        statement.name.text === name.text,
    );
}

/**
The types some props give `name`, written there or in a type of the file's.
*/
function propTypes(props: ts.Node, name: string): ts.Node[] {
  const types: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertySignature(node)) {
      if (textOf(node.name) === name) types.push(node.type ?? node);
      return;
    }
    const named = ts.isIdentifier(node) ? typeNamed(node) : undefined;
    if (named !== undefined && named !== node.parent) {
      types.push(...propTypes(named, name));
    }
    ts.forEachChild(node, visit);
  };
  visit(props);
  return types;
}

/**
The name a pattern takes `local` from: `a` of `{ a: local }`.
*/
function propertyTaken(pattern: ts.BindingName, local: string): string {
  const element = ts.isObjectBindingPattern(pattern)
    ? pattern.elements.find(({ name }) => name.getText() === local)
    : undefined;
  return element?.propertyName === undefined
    ? local
    : textOf(element.propertyName);
}

/**
 * The types a parameter gives `name`, itself or one of its props; none when
 * it isn't typed, and undefined when no parameter gives it.
 */
export function typesHanded(name: ts.Identifier): ts.Node[] | undefined {
  for (let at: ts.Node = name; !ts.isSourceFile(at); at = at.parent) {
    const given = ts.isFunctionLike(at)
      ? at.parameters.find((one) => patternNames(one.name).includes(name.text))
      : undefined;
    if (given === undefined) continue;
    if (given.type === undefined) return [];
    return ts.isIdentifier(given.name)
      ? [given.type]
      : propTypes(given.type, propertyTaken(given.name, name.text));
  }
  return undefined;
}

/**
The function, block or file a declaration's name can be used in.
*/
function scopeOf(declared: ts.Node): ts.Node | undefined {
  return ts.findAncestor(
    declared.parent,
    (at) => ts.isBlock(at) || ts.isFunctionLike(at) || ts.isSourceFile(at),
  );
}

type Declared =
  ts.BindingElement | ts.ParameterDeclaration | ts.VariableDeclaration;

/**
The nearest variable, parameter or part of a pattern that `name` is.
*/
function declaredAt(name: ts.Identifier): Declared | undefined {
  const all = pickNodes(name.getSourceFile(), (node) =>
    (ts.isVariableDeclaration(node) ||
      ts.isBindingElement(node) ||
      ts.isParameter(node)) &&
    node.name.getText() === name.text
      ? node
      : undefined,
  );
  for (let at: ts.Node = name; !ts.isSourceFile(at); at = at.parent) {
    const { parent } = at;
    const near = all.find((declared) => scopeOf(declared) === parent);
    if (near !== undefined) return near;
  }
  return undefined;
}

/**
 * The types that say what a name holds: a parameter's, a variable's own,
 * or, for one taken out of a typed value, that member's. None when the
 * code doesn't say.
 */
export function typesOf(name: ts.Identifier): ts.Node[] {
  const declared = declaredAt(name);
  if (declared === undefined) return [];
  if (!ts.isBindingElement(declared)) {
    return declared.type === undefined ? [] : [declared.type];
  }
  const from = declared.parent.parent;
  if (ts.isBindingElement(from)) return [];
  const { initializer, type } = from;
  const types =
    type === undefined &&
    initializer !== undefined &&
    ts.isIdentifier(initializer)
      ? typesOf(initializer)
      : [type].filter((one) => one !== undefined);
  const property = textOf(declared.propertyName ?? name);
  return types.flatMap((one) => propTypes(one, property));
}

/**
The type behind a name of the file's own, and behind `Readonly<…>`.
*/
function typeBehind(type: ts.Node): ts.Node {
  let at = type;
  for (;;) {
    let next: ts.Node | undefined;
    if (ts.isTypeAliasDeclaration(at)) next = at.type;
    else if (ts.isTypeReferenceNode(at) && ts.isIdentifier(at.typeName)) {
      next =
        at.typeName.text === "Readonly"
          ? at.typeArguments?.[0]
          : typeNamed(at.typeName);
    }
    if (next === undefined) return at;
    at = next;
  }
}

/**
 * Every member a type has, by name; undefined when it isn't all written in
 * this file.
 */
export function memberNamesOf(type: ts.Node): string[] | undefined {
  const written = typeBehind(type);
  const isRead =
    ts.isTypeLiteralNode(written) ||
    (ts.isInterfaceDeclaration(written) &&
      written.heritageClauses === undefined);
  if (!isRead) return undefined;
  const names = written.members.map(({ name }) =>
    name === undefined || ts.isComputedPropertyName(name)
      ? undefined
      : textOf(name),
  );
  return names.every((name) => name !== undefined) ? names : undefined;
}
