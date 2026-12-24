import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/*
 * A form of the office that is sent again after its answer was lost gets that answer again, and nothing happens
 * twice (src/server/once.ts). Every office action is held to it here: it runs its step in `sameAnswer`, or hands
 * its form to a step that takes it once (`transactOnce`), or is named below with the reason why it does neither.
 */

const ACTIONS = 'src/app/actions/admin'

/** The functions of a file by name, with what each calls. */
function functionsOf(file: string): Map<string, { exported: boolean; code: string; calls: Set<string>; takesForm: boolean }> {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const found = new Map<string, { exported: boolean; code: string; calls: Set<string>; takesForm: boolean }>()
  const add = (name: string, node: ts.Node, parameters: readonly ts.ParameterDeclaration[], exported: boolean) => {
    const calls = new Set<string>()
    const look = (at: ts.Node) => {
      if (ts.isCallExpression(at) && ts.isIdentifier(at.expression)) calls.add(at.expression.text)
      ts.forEachChild(at, look)
    }
    look(node)
    // The key comes in the form, or beside what is not sent as one (the dispatch table, a spreadsheet's text).
    const takesForm = parameters.some((parameter) => parameter.type?.getText(source) === 'FormData' || ['form', 'key'].includes(parameter.name.getText(source)))
    found.set(name, { exported, code: node.getText(source), calls, takesForm })
  }
  for (const statement of source.statements) {
    const exported = ts.canHaveModifiers(statement) && Boolean(ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword))
    if (ts.isFunctionDeclaration(statement) && statement.name) add(statement.name.text, statement, statement.parameters, exported)
    if (ts.isVariableStatement(statement)) {
      for (const { name, initializer } of statement.declarationList.declarations) {
        if (ts.isIdentifier(name) && initializer && ts.isArrowFunction(initializer)) add(name.text, initializer, initializer.parameters, exported)
      }
    }
  }
  return found
}

/** Whether a function calls another, itself or through the functions of its own file. */
function reaches(functions: ReturnType<typeof functionsOf>, from: string, to: readonly string[], seen = new Set<string>()): boolean {
  if (seen.has(from)) return false
  seen.add(from)
  return [...(functions.get(from)?.calls ?? [])].some((name) => to.includes(name) || reaches(functions, name, to, seen))
}

const files = readdirSync(ACTIONS, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.ts'))
const actions = files.flatMap((name) => {
  const file = join(ACTIONS, name)
  // Not itself a module of actions: `done` is there, which runs a step in `sameAnswer`.
  if (!/^'use server'/.test(readFileSync(file, 'utf8'))) return []
  const functions = functionsOf(file)
  return [...functions].filter(([, { exported }]) => exported).map(([action, { takesForm, code }]) => ({ action, file, code, held: takesForm && reaches(functions, action, ['sameAnswer', 'done']) }))
})

/** The form is taken once by the step itself, in its own transaction: the answer needs no keeping beside it. Each with the function that does so. */
const TAKEN_BY_THE_STEP: Record<string, readonly [file: string, step: string]> = {
  // It answers by opening the complaint's page.
  recordComplaintAction: ['src/server/admin/complaints.ts', 'recordComplaint'],
  writeToCustomerAction: ['src/server/admin/messages.ts', 'writeToCustomer'],
  // Sent again with another customer or other items, it says which order was placed and offers to begin another.
  createOrderAction: ['src/server/admin/new-order.ts', 'createOrder'],
  adjustStockAction: ['src/server/admin/stock.ts', 'adjustStock'],
  adjustProductStockAction: ['src/server/admin/stock.ts', 'adjustProductStock'],
}

const READS = 'only reads'
const PASSWORD = 'its answer holds a password, which is never kept; another can be given'
const SIGNS_IN = 'nobody is signed in yet, or the answer is the password itself; sent again it says how things stand'
const ONE_BUTTON = 'a button without a form; pressed again it finds the shop as it is, and nothing is added'

/** Neither, on purpose. */
const EXCEPT: Record<string, string> = {
  staffSignInAction: SIGNS_IN,
  recoverAction: SIGNS_IN,
  changePasswordAction: SIGNS_IN,
  createRecoveryCodesAction: PASSWORD,
  addStaffAction: PASSWORD,
  reactivateStaffAction: PASSWORD,
  resetStaffPasswordAction: PASSWORD,
  hideOpeningAction: ONE_BUTTON,
  showOpeningAction: ONE_BUTTON,
  clearSampleDataAction: ONE_BUTTON,
  sendTestEmailAction: 'another test email to oneself does no harm',
  sendWaitingAction: 'it sends what is waiting; what has been sent no longer is',
  removeSubscriberAction: 'its answer names the address removed, which is kept nowhere',
  previewDetailsAction: 'keeps what is typed for its own preview; nothing else changes',
  staffSessionAction: READS,
  findOrderToAddAction: READS,
  findCustomerAction: READS,
  searchItemsAction: READS,
  checkSheetAction: READS,
  pickerPhotographsAction: READS,
  pickerProductsAction: READS,
  namedProductsAction: READS,
  olderVersionsAction: READS,
  versionChangesAction: READS,
}

describe('a form of the office sent again', () => {
  it('gets the answer it had, whichever action it is sent to', () => {
    expect(files.length).toBeGreaterThan(25)
    expect(actions.length).toBeGreaterThan(140)
    const open = actions.filter(({ action, held }) => !held && !(action in TAKEN_BY_THE_STEP) && !(action in EXCEPT)).map(({ action, file }) => `${file}: ${action}`)
    expect(open, 'run the step in sameAnswer (src/server/once.ts), or `done` for a site action; one that adds something, in transactOnce too').toEqual([])
  })

  it('is taken once by a step that adds something, inside the step’s own transaction', () => {
    for (const [action, [file, step]] of Object.entries(TAKEN_BY_THE_STEP)) {
      const found = actions.find((one) => one.action === action)
      expect(found?.code, action).toContain(`${step}(`)
      expect(reaches(functionsOf(file), step, ['transactOnce']), `${step} in ${file}`).toBe(true)
    }
  })

  it('has no exception that is not needed: each is an action still there, held in no other way', () => {
    const named = [...Object.keys(EXCEPT), ...Object.keys(TAKEN_BY_THE_STEP)]
    expect(new Set(named).size).toBe(named.length)
    expect(named.filter((name) => !actions.some(({ action, held }) => action === name && !held))).toEqual([])
  })

  it('with a photograph, which goes to an address of its own, hands its form to the step', () => {
    for (const [route, file, step] of [
      ['src/app/(admin)/admin/(office)/products/[slug]/photographs/route.ts', 'src/server/admin/images.ts', 'addImage'],
      ['src/app/(admin)/admin/(office)/site/photographs/upload/route.ts', 'src/server/admin/site/media.ts', 'uploadPhotograph'],
    ] as const) {
      expect(readFileSync(route, 'utf8'), route).toMatch(new RegExp(`\\b${step}\\([^;]*, form\\)`))
      expect(reaches(functionsOf(file), step, ['transactOnce']), step).toBe(true)
    }
  })

  it('keeps what else its page holds: the page is read again only when the shop answers', () => {
    const screens = ['src/ui/admin', 'src/app/(admin)'].flatMap((folder) => readdirSync(folder, { recursive: true, encoding: 'utf8' }).map((name) => join(folder, name))).filter((file) => /\.tsx?$/.test(file))
    const itself = screens.filter((file) => /\brouter\.refresh\(/.test(readFileSync(file, 'utf8')))
    expect(itself, 'useRefresh (src/ui/admin): without a connection the framework hands the page to the browser, which puts its own error page there').toEqual([join('src/ui/admin/useRefresh', 'index.ts')])
  })
})
