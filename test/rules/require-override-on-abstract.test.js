const { RuleTester } = require('eslint')
const plugin = require('../../dist/index.js')
const path = require('path')
const tsParser = require('@typescript-eslint/parser')

const typeAwareRuleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    parserOptions: {
      ecmaVersion: 2020,
      sourceType: 'module',
      ecmaFeatures: { jsx: true },
      tsconfigRootDir: path.resolve(__dirname, '../fixtures'),
      project: './tsconfig.json',
      // CI=true 时解析器默认从磁盘读取文件，会忽略用例传入的 code，因此关闭该推断
      disallowAutomaticSingleRunInference: true,
    },
  },
})

describe('require-override-on-abstract', () => {
  typeAwareRuleTester.run('require-override-on-abstract', plugin.rules['require-override-on-abstract'], {
    valid: [
      // 已显式标注 override 的方法与属性
      {
        code: `
        abstract class Base {
          abstract name: string
          abstract run(): void
        }
        class Sub extends Base {
          override name = 'ok'
          override run() {}
        }
        `,
        filename: path.resolve(__dirname, '../fixtures', 'valid.ts'),
      },

      // 带访问修饰符且已标注 override
      {
        code: `
        abstract class Base {
          abstract getValue(): number
        }
        class Sub extends Base {
          public override getValue() {
            return 1
          }
        }
        `,
        filename: path.resolve(__dirname, '../fixtures', 'valid.ts'),
      },

      // 子类仍声明为 abstract，不要求 override
      {
        code: `
        abstract class Base {
          abstract run(): void
        }
        abstract class Mid extends Base {
          abstract run(): void
        }
        `,
        filename: path.resolve(__dirname, '../fixtures', 'valid.ts'),
      },

      // 覆盖普通非抽象父类方法（本规则只检查抽象成员）
      {
        code: `
        class Base {
          run() {}
        }
        class Sub extends Base {
          run() {}
        }
        `,
        filename: path.resolve(__dirname, '../fixtures', 'valid.ts'),
      },

      // 无父类或非抽象父类、构造函数与静态成员不触发
      {
        code: `
        abstract class Base {
          abstract run(): void
        }
        class Sub extends Base {
          static run() {}
          constructor() {
            super()
          }
          override run() {}
        }
        `,
        filename: path.resolve(__dirname, '../fixtures', 'valid.ts'),
      },

      // 多层继承：祖父类的抽象成员在子类已标注 override
      {
        code: `
        abstract class GrandBase {
          abstract execute(): void
        }
        abstract class MidBase extends GrandBase {}
        class Leaf extends MidBase {
          override execute() {}
        }
        `,
        filename: path.resolve(__dirname, '../fixtures', 'valid.ts'),
      },
    ],
    invalid: [
      // 缺少 override 的抽象方法与抽象属性（含自动修复）
      {
        code: `
        abstract class Base {
          abstract name: string
          abstract run(): void
        }
        class Sub extends Base {
          name = 'ok'
          run() {}
        }
        `,
        output: `
        abstract class Base {
          abstract name: string
          abstract run(): void
        }
        class Sub extends Base {
          override name = 'ok'
          override run() {}
        }
        `,
        filename: path.resolve(__dirname, '../fixtures', 'invalid.ts'),
        errors: [
          { messageId: 'missingOverride', data: { name: 'name' } },
          { messageId: 'missingOverride', data: { name: 'run' } },
        ],
      },

      // 带 public / protected 访问修饰符：override 应插在访问修饰符之后
      {
        code: `
        abstract class Base {
          abstract run(): void
          protected abstract step(): void
        }
        class Sub extends Base {
          public run() {}
          protected step() {}
        }
        `,
        output: `
        abstract class Base {
          abstract run(): void
          protected abstract step(): void
        }
        class Sub extends Base {
          public override run() {}
          protected override step() {}
        }
        `,
        filename: path.resolve(__dirname, '../fixtures', 'invalid.ts'),
        errors: [
          { messageId: 'missingOverride', data: { name: 'run' } },
          { messageId: 'missingOverride', data: { name: 'step' } },
        ],
      },

      // 带 async / readonly 等非访问修饰符：override 应插在首个修饰符之前
      {
        code: `
        abstract class Base {
          abstract label: string
          abstract fetchData(): Promise<void>
        }
        class Sub extends Base {
          readonly label = 'x'
          async fetchData() {}
        }
        `,
        output: `
        abstract class Base {
          abstract label: string
          abstract fetchData(): Promise<void>
        }
        class Sub extends Base {
          override readonly label = 'x'
          override async fetchData() {}
        }
        `,
        filename: path.resolve(__dirname, '../fixtures', 'invalid.ts'),
        errors: [
          { messageId: 'missingOverride', data: { name: 'label' } },
          { messageId: 'missingOverride', data: { name: 'fetchData' } },
        ],
      },

      // 多层抽象继承 + ClassExpression
      {
        code: `
        abstract class GrandBase {
          abstract execute(): void
        }
        abstract class MidBase extends GrandBase {}
        const Leaf = class extends MidBase {
          execute() {}
        }
        `,
        output: `
        abstract class GrandBase {
          abstract execute(): void
        }
        abstract class MidBase extends GrandBase {}
        const Leaf = class extends MidBase {
          override execute() {}
        }
        `,
        filename: path.resolve(__dirname, '../fixtures', 'invalid.ts'),
        errors: [{ messageId: 'missingOverride', data: { name: 'execute' } }],
      },
    ],
  })
})
