import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/*
 * A form in a form: the browser reads the inner one as a part of the outer, or sends it by itself, past React. Its button
 * then does nothing, as "Leave without saving" once did in five windows of the office. A component that draws a form of its
 * own (a dialog that asks something, LeaveGuard) stands beside the form it belongs to.
 */

const FORMS = ['form', 'OfficeForm', 'ShopForm']

/** Drawn at the end of the page (`createPortal`), wherever they are written: the form around them is not around their own. */
const ELSEWHERE = ['src/app/(checkout)/checkout/CheckoutForm.tsx <SignInLink>']

const files = ['src/app', 'src/ui'].flatMap((root) =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => join(root, name)),
)

/** Every component with the elements it draws, and every element written inside a form. */
function elements() {
  const drawnBy = new Map<string, Set<string>>()
  const inForms: { file: string; tag: string }[] = []
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const visit = (node: ts.Node, component: string | null, inForm: boolean): void => {
      const name =
        ts.isFunctionDeclaration(node) || (ts.isVariableDeclaration(node) && node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)))
          ? (node.name?.getText(source) ?? '')
          : ''
      const drawing = /^[A-Z]/.test(name) ? name : component
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(source)
        if (drawing) drawnBy.set(drawing, (drawnBy.get(drawing) ?? new Set()).add(tag))
        if (inForm) inForms.push({ file, tag })
      }
      if (ts.isJsxElement(node) && FORMS.includes(node.openingElement.tagName.getText(source))) {
        // The form's own opening tag is not inside it.
        visit(node.openingElement, drawing, inForm)
        for (const child of node.children) visit(child, drawing, true)
        return
      }
      ts.forEachChild(node, (child) => visit(child, drawing, inForm))
    }
    visit(source, null, false)
  }
  return { drawnBy, inForms }
}

describe('a component that draws a form of its own', () => {
  const { drawnBy, inForms } = elements()
  const bearing = new Set(FORMS)
  for (let found = 0; found !== bearing.size; ) {
    found = bearing.size
    for (const [name, tags] of drawnBy) if ([...tags].some((tag) => bearing.has(tag))) bearing.add(name)
  }

  it('is known, through whatever draws it', () => {
    expect(inForms.length).toBeGreaterThan(400)
    for (const name of ['LeaveGuard', 'ConfirmDialog', 'FormDialog', 'SignInForm', 'SignInLink', 'ProductStockForm']) expect(bearing, name).toContain(name)
    for (const name of ['Button', 'Field', 'TextInput', 'Price']) expect(bearing, name).not.toContain(name)
  })

  it('never stands inside another form', () => {
    expect([...new Set(inForms.filter(({ tag }) => bearing.has(tag)).map(({ file, tag }) => `${file} <${tag}>`))]).toEqual(ELSEWHERE)
  })
})
