import ts from "typescript";
import { required } from "./required.ts";
import { nativeVariable } from "./ast.ts";

const primitiveOperators = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.SlashToken, ts.SyntaxKind.PercentToken,
  ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.EqualsToken, ts.SyntaxKind.PlusEqualsToken, ts.SyntaxKind.MinusEqualsToken
]);

function literal(node: ts.Expression): boolean {
  return ts.isNumericLiteral(node) || ts.isStringLiteral(node) ||
    node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword ||
    node.kind === ts.SyntaxKind.NullKeyword;
}

function primitive(node: ts.Expression, checker: ts.TypeChecker): boolean {
  if (literal(node)) return true;
  if (ts.isIdentifier(node)) return Boolean(checker.getTypeAtLocation(node).flags & (ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike));
  if (ts.isParenthesizedExpression(node)) return primitive(node.expression, checker);
  if (ts.isPrefixUnaryExpression(node)) {
    return [ts.SyntaxKind.ExclamationToken, ts.SyntaxKind.MinusToken, ts.SyntaxKind.PlusToken].includes(node.operator)
      && primitive(node.operand, checker);
  }
  return ts.isBinaryExpression(node) && primitiveOperators.has(node.operatorToken.kind) &&
    primitive(node.left, checker) && primitive(node.right, checker);
}

function localStatement(node: ts.Statement, checker: ts.TypeChecker): boolean {
  if (ts.isBlock(node)) return node.statements.every(statement => localStatement(statement, checker));
  if (ts.isIfStatement(node)) {
    const alternate = node.elseStatement ?? null;
    return primitive(node.expression, checker) && localStatement(node.thenStatement, checker) && (!alternate || localStatement(alternate, checker));
  }
  if (ts.isThrowStatement(node)) return literal(node.expression);
  if (ts.isReturnStatement(node)) {
    const expression = node.expression ?? null;
    return !expression || primitive(expression, checker);
  }
  if (ts.isExpressionStatement(node)) return primitive(node.expression, checker);
  if (ts.isVariableStatement(node)) return node.declarationList.declarations.every(declaration => {
    const initializer = declaration.initializer ?? null;
    return ts.isIdentifier(declaration.name) && initializer !== null && primitive(initializer, checker);
  });
  return ts.isEmptyStatement(node);
}

function synchronousOwner(node: ts.Node): boolean {
  let owner = node.parent;
  while (!ts.isSourceFile(owner)) {
    if (ts.isFunctionLike(owner)) {
      return !ts.canHaveModifiers(owner) || !(ts.getModifiers(owner) ?? []).some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword);
    }
    owner = owner.parent;
  }
  return false;
}

function closedCatch(node: ts.TryStatement, checker: ts.TypeChecker): boolean {
  const clause = node.catchClause ?? null;
  const binding = clause ? clause.variableDeclaration ?? null : null;
  if (binding && (!ts.isIdentifier(binding.name) || !numericThrows(node.tryBlock))) return false;
  return clause !== null && !(node.finallyBlock ?? null) && synchronousOwner(node) &&
    node.tryBlock.statements.every(statement => localStatement(statement, checker));
}

function numericThrows(node: ts.Node): boolean {
  if (ts.isThrowStatement(node)) return ts.isNumericLiteral(node.expression);
  return node.getChildren().every(numericThrows);
}

/** Select only catches whose entire exceptional control flow is statically contained. */
export function planLocalExceptions(sources: readonly ts.SourceFile[], checker: ts.TypeChecker): ReadonlySet<ts.Node> {
  const accepted = new Set<ts.Node>();
  const collectThrows = (node: ts.Node): void => {
    if (ts.isThrowStatement(node)) accepted.add(node);
    ts.forEachChild(node, collectThrows);
  };
  const walk = (node: ts.Node): void => {
    if (ts.isTryStatement(node) && closedCatch(node, checker)) {
      accepted.add(node);
      collectThrows(node.tryBlock);
    }
    ts.forEachChild(node, walk);
  };
  for (const source of sources) walk(source);
  return accepted;
}

/** Replace a verified closed catch with a scoped flag and single-iteration loop. */
export function lowerLocalCatch(node: ts.TryStatement, context: ts.TransformationContext): ts.Block {
  const factory = context.factory;
  const clause = required(node.catchClause ?? null, "local catch clause");
  const caught = factory.createUniqueName("__bq_caught");
  const binding = clause.variableDeclaration ?? null;
  const payload = factory.createUniqueName("__bq_payload");
  const rewrite = (statement: ts.Node): ts.Node => {
    if (!ts.isThrowStatement(statement)) return ts.visitEachChild(statement, rewrite, context);
    return factory.createBlock([
      ...(binding ? [factory.createExpressionStatement(factory.createAssignment(payload, statement.expression))] : []),
      factory.createExpressionStatement(factory.createAssignment(caught, factory.createTrue())),
      factory.createBreakStatement()
    ], true);
  };
  const body = ts.visitEachChild(node.tryBlock, rewrite, context);
  return factory.createBlock([
    factory.createVariableStatement([], factory.createVariableDeclarationList([
      nativeVariable(caught, factory.createTypeReferenceNode("bool"), factory.createFalse()),
      ...(binding ? [nativeVariable(payload, factory.createTypeReferenceNode("f64"), factory.createNumericLiteral(0))] : [])
    ], ts.NodeFlags.Let)),
    factory.createDoStatement(body, factory.createFalse()),
    factory.createIfStatement(caught, binding ? factory.createBlock([
      factory.createVariableStatement([], factory.createVariableDeclarationList([
        nativeVariable(binding.name, factory.createTypeReferenceNode("f64"), payload)
      ], ts.NodeFlags.Const)),
      ...clause.block.statements
    ], true) : clause.block)
  ], true);
}
