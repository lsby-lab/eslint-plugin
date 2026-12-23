// 实现抽象基类的抽象方法或抽象属性时，必须显式添加 override 修饰符
// 因为 TypeScript 的 noImplicitOverride 不会要求实现 abstract 成员时加 override，
// 显式标注能明确体现继承契约，并防止基类后续将抽象成员改名、移除或改为普通实现时子类静默脱节

import ts from 'typescript'
import type { ParserServicesWithTypeInformation, TSESLint, TSESTree } from '@typescript-eslint/utils'

type ClassMember = TSESTree.MethodDefinition | TSESTree.PropertyDefinition | TSESTree.AccessorProperty

/**
 * 沿父类继承链收集所有非静态抽象成员名称
 */
function collectAbstractMembers(baseType: ts.Type): Set<string> {
  const abstractMembers = new Set<string>()
  const visited = new Set<ts.Type>()

  const visitBase = (type: ts.Type): void => {
    if (visited.has(type)) return
    visited.add(type)

    for (const symbol of type.getProperties()) {
      const declarations = symbol.getDeclarations() ?? []
      const isAbstract = declarations.some(
        (decl) => (ts.getCombinedModifierFlags(decl) & ts.ModifierFlags.Abstract) !== 0,
      )
      if (isAbstract) {
        abstractMembers.add(symbol.getName())
      }
    }

    if (type.isClassOrInterface()) {
      for (const superType of type.getBaseTypes() ?? []) {
        visitBase(superType)
      }
    }
  }

  visitBase(baseType)
  return abstractMembers
}

/**
 * 获取类成员的静态属性名（仅支持标识符与字面量）
 */
function getMemberName(member: ClassMember): string | null {
  if (member.computed) return null
  if (member.key.type === 'Identifier') return member.key.name
  if (member.key.type === 'Literal') return String(member.key.value)
  return null
}

/**
 * 强制继承抽象类并实现其抽象方法或抽象属性时，必须显式标注 override 修饰符，并提供自动修复
 */
const rule: TSESLint.RuleModule<'missingOverride', []> = {
  meta: {
    type: 'suggestion',
    docs: { description: '实现抽象基类的抽象方法或抽象属性时必须显式添加 override 修饰符' },
    fixable: 'code',
    schema: [],
    messages: { missingOverride: '实现抽象父类成员「{{name}}」时必须显式添加 override 修饰符' },
  },
  defaultOptions: [],
  create(context: TSESLint.RuleContext<'missingOverride', []>): TSESLint.RuleListener {
    const parserServices =
      (context.parserServices as ParserServicesWithTypeInformation | undefined) ??
      (context.sourceCode?.parserServices as ParserServicesWithTypeInformation | undefined)

    if (!parserServices?.program || !parserServices.esTreeNodeToTSNodeMap) {
      return {}
    }

    const checker = parserServices.program.getTypeChecker()

    const checkClass = (classNode: TSESTree.ClassDeclaration | TSESTree.ClassExpression): void => {
      if (classNode.superClass === null) return

      const tsClassNode = parserServices.esTreeNodeToTSNodeMap.get(classNode)
      if (tsClassNode === undefined) return

      const rawType = checker.getTypeAtLocation(tsClassNode)
      const classType = rawType.isClassOrInterface() ? rawType : rawType.getConstructSignatures()[0]?.getReturnType()
      const abstractMembers = new Set<string>()
      if (classType !== undefined && classType.isClassOrInterface()) {
        for (const baseType of classType.getBaseTypes() ?? []) {
          for (const name of collectAbstractMembers(baseType)) {
            abstractMembers.add(name)
          }
        }
      }
      if (abstractMembers.size === 0) return

      for (const member of classNode.body.body) {
        if (
          member.type !== 'MethodDefinition' &&
          member.type !== 'PropertyDefinition' &&
          member.type !== 'AccessorProperty'
        ) {
          continue
        }
        if (member.static || (member.type === 'MethodDefinition' && member.kind === 'constructor')) {
          continue
        }

        const tsMember = parserServices.esTreeNodeToTSNodeMap.get(member)
        if (tsMember === undefined) continue

        const modifierFlags = ts.getCombinedModifierFlags(tsMember)
        if ((modifierFlags & ts.ModifierFlags.Abstract) !== 0) continue
        if ((modifierFlags & ts.ModifierFlags.Override) !== 0) continue

        const name = getMemberName(member)
        if (name === null || !abstractMembers.has(name)) continue

        context.report({
          node: member.key,
          messageId: 'missingOverride',
          data: { name },
          fix(fixer) {
            const modifiers = ts.canHaveModifiers(tsMember) ? (ts.getModifiers(tsMember) ?? []) : []
            const accessModifier = modifiers.find(
              (m) =>
                m.kind === ts.SyntaxKind.PublicKeyword ||
                m.kind === ts.SyntaxKind.ProtectedKeyword ||
                m.kind === ts.SyntaxKind.PrivateKeyword,
            )
            if (accessModifier !== undefined) {
              return fixer.insertTextAfterRange([accessModifier.getStart(), accessModifier.getEnd()], ' override')
            }
            const firstModifier = modifiers[0]
            if (firstModifier !== undefined) {
              return fixer.insertTextBeforeRange([firstModifier.getStart(), firstModifier.getEnd()], 'override ')
            }
            return fixer.insertTextBefore(member.key, 'override ')
          },
        })
      }
    }

    return { ClassDeclaration: checkClass, ClassExpression: checkClass }
  },
}

export default rule
